import * as Cloudflare from "@alchemy.run/cloudflare";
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
  // Best effort: never fails and may return before the click is persisted.
  readonly recordClick: (code: Code) => Effect.Effect<void>;
  readonly clicks: (code: Code) => Effect.Effect<number, StoreError>;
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
      const counts = yield* Ref.make<ReadonlyMap<Code, number>>(new Map());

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

      const recordClick = (code: Code) =>
        Ref.update(counts, (map) => new Map(map).set(code, (map.get(code) ?? 0) + 1));

      const clicks = (code: Code) => Effect.map(Ref.get(counts), (map) => map.get(code) ?? 0);

      return LinkStore.of({ create, get, recordClick, clicks });
    }),
  );

  // Backed by a KV namespace client obtained in the Worker's setup phase.
  // KV calls only run inside a request (they require RuntimeContext), so provide
  // this layer per request in `fetch`.
  //
  // KV has no put-if-absent and no atomic increment, so both writes here are
  // read-then-write:
  // - `create`: two concurrent creates of the same code can both succeed (last
  //   write wins). Fine for random codes.
  // - `recordClick`: concurrent clicks overwrite each other, reads can be up to
  //   ~60s stale at other edge locations, and KV allows ~1 write/sec per key.
  //   Counts undercount under load. A Durable Object per code would make both exact.
  static readonly layerKv = (kv: Cloudflare.KV.ReadWriteNamespaceClient) =>
    Layer.effect(
      LinkStore,
      Effect.gen(function* () {
        const runtime = yield* RuntimeContext;
        const LinkJson = Schema.fromJsonString(Link);
        const ClickCount = Schema.NumberFromString.check(Schema.isInt());
        const key = (code: Code) => `link:${code}`;
        const clicksKey = (code: Code) => `clicks:${code}`;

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

        const clicks = Effect.fn("LinkStore.clicks")(function* (code: Code) {
          const value = yield* run("get", kv.get(clicksKey(code)));
          if (value === null) return 0;
          return yield* run("decode", Schema.decodeEffect(ClickCount)(value));
        });

        // Runs after the response is sent (ctx.waitUntil), so redirects don't wait on KV.
        const recordClick = (code: Code) =>
          Cloudflare.waitUntil(
            Effect.gen(function* () {
              const current = yield* clicks(code);
              yield* run("put", kv.put(clicksKey(code), String(current + 1)));
            }).pipe(Effect.catchTag("StoreError", (e) => Effect.logWarning("click not recorded", e))),
          ).pipe(Effect.provideService(RuntimeContext, runtime));

        return LinkStore.of({ create, get, recordClick, clicks });
      }),
    );
}
