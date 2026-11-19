import type * as Cloudflare from "@alchemy.run/cloudflare";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import { Code, Link } from "./Link.ts";

export class CodeTaken extends Schema.TaggedError<CodeTaken>()("CodeTaken", { code: Code }) {}

export class LinkNotFound extends Schema.TaggedError<LinkNotFound>()("LinkNotFound", {
  code: Code,
}) {}

// Infrastructure failure: the backend errored or returned data we can't decode.
export class StoreError extends Schema.TaggedError<StoreError>()("StoreError", {
  operation: Schema.String,
  cause: Schema.Defect(),
}) {}

export interface LinkStoreShape {
  // Fails with CodeTaken if a link with this code already exists.
  readonly create: (link: Link) => Effect.Effect<void, CodeTaken | StoreError>;
  readonly get: (code: Code) => Effect.Effect<Link, LinkNotFound | StoreError>;
}

// Persistence for short links. Handlers depend on this tag; the Worker picks
// `layerKv`, tests pick `layerMemory`.
export class LinkStore extends Context.Service<LinkStore, LinkStoreShape>()(
  "effectlab/LinkStore",
) {
  // Fresh, empty store per layer build. Create is atomic (check and insert in one Ref.modify).
  static readonly layerMemory = Layer.effect(
    LinkStore,
    Effect.gen(function* () {
      const links = yield* Ref.make<ReadonlyMap<Code, Link>>(new Map());

      const create = Effect.fn("LinkStore.create")(function* (link: Link) {
        const inserted = yield* Ref.modify(links, (map) =>
          map.has(link.code) ? [false, map] : [true, new Map(map).set(link.code, link)],
        );
        if (!inserted) return yield* new CodeTaken({ code: link.code });
      });

      const get = Effect.fn("LinkStore.get")(function* (code: Code) {
        const link = (yield* Ref.get(links)).get(code);
        if (link === undefined) return yield* new LinkNotFound({ code });
        return link;
      });

      return LinkStore.of({ create, get });
    }),
  );

  // Backed by a KV namespace client obtained in the Worker's setup phase.
  // KV calls only run inside a request (they require RuntimeContext), so provide
  // this layer per request in `fetch`.
  //
  // KV has no put-if-absent: `create` is check-then-put, so two concurrent creates
  // of the same code can both succeed (last write wins). Acceptable for random
  // codes; a Durable Object would make it exact.
  static readonly layerKv = (kv: Cloudflare.KV.ReadWriteNamespaceClient) =>
    Layer.effect(
      LinkStore,
      Effect.gen(function* () {
        const runtime = yield* RuntimeContext;
        const LinkJson = Schema.fromJsonString(Link);
        const key = (code: Code) => `link:${code}`;

        const run = <A, E>(operation: string, effect: Effect.Effect<A, E, RuntimeContext>) =>
          effect.pipe(
            Effect.provideService(RuntimeContext, runtime),
            Effect.mapError((cause) => new StoreError({ operation, cause })),
          );

        const create = Effect.fn("LinkStore.create")(function* (link: Link) {
          const existing = yield* run("get", kv.get(key(link.code)));
          if (existing !== null) return yield* new CodeTaken({ code: link.code });
          const json = yield* run("encode", Schema.encodeEffect(LinkJson)(link));
          yield* run("put", kv.put(key(link.code), json));
        });

        const get = Effect.fn("LinkStore.get")(function* (code: Code) {
          const json = yield* run("get", kv.get(key(code)));
          if (json === null) return yield* new LinkNotFound({ code });
          return yield* run("decode", Schema.decodeEffect(LinkJson)(json));
        });

        return LinkStore.of({ create, get });
      }),
    );
}
