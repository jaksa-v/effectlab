import * as Cloudflare from "@alchemy.run/cloudflare";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { Code, Link } from "./Link.ts";
import { InfraError } from "../InfraError.ts";
import { CodeTaken, LinkNotFound, LinkStore } from "./LinkStore.ts";

type StoredLink = typeof Link.Encoded;

export class LinkObject extends Cloudflare.DurableObject<LinkObject>()(
  "LinkObject",
  Effect.map(Cloudflare.DurableObjectState, (state) =>
    Effect.sync(() => {
      const kv = state.storage.kv;
      const clicks = () => kv.get<number>("clicks") ?? 0;

      return {
        create: (link: StoredLink) =>
          Effect.sync(() => {
            if (kv.get("link") !== undefined) return false;
            kv.put("link", link);
            return true;
          }),
        get: () => Effect.sync(() => kv.get<StoredLink>("link")),
        recordClick: () => Effect.sync(() => kv.put("clicks", clicks() + 1)),
        clicks: () => Effect.sync(clicks),
      };
    }),
  ),
) {}

export const layer = (links: Cloudflare.DurableObject<LinkObject>) =>
  Layer.effect(
    LinkStore,
    Effect.gen(function* () {
      const runtime = yield* RuntimeContext;

      const run = <A, E>(operation: string, effect: Effect.Effect<A, E, RuntimeContext>) =>
        effect.pipe(
          Effect.provideService(RuntimeContext, runtime),
          Effect.mapError((cause) => new InfraError({ operation, cause })),
        );

      const create = Effect.fn("LinkStore.create")(function* (link: Link) {
        const stored = yield* run("encode", Schema.encodeEffect(Link)(link));
        const inserted = yield* run("create", links.getByName(link.code).create(stored));
        if (!inserted) return yield* new CodeTaken({ code: link.code });
      });

      const get = Effect.fn("LinkStore.get")(function* (code: Code) {
        const stored = yield* run("get", links.getByName(code).get());
        if (stored === undefined) return yield* new LinkNotFound({ code });
        return yield* run("decode", Schema.decodeEffect(Link)(stored));
      });

      const clicks = (code: Code) => run("clicks", links.getByName(code).clicks());

      const recordClick = (code: Code) =>
        Cloudflare.waitUntil(
          run("recordClick", links.getByName(code).recordClick()).pipe(
            Effect.catchTag("InfraError", (e) => Effect.logWarning("click not recorded", e)),
          ),
        ).pipe(Effect.provideService(RuntimeContext, runtime));

      return LinkStore.of({ create, get, recordClick, clicks });
    }),
  );
