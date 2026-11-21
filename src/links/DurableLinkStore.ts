import * as Cloudflare from "@alchemy.run/cloudflare";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { Code, Link } from "./Link.ts";
import { infraError } from "../InfraError.ts";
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
      const withRuntime = Effect.provideService(RuntimeContext, yield* RuntimeContext);

      const create = Effect.fn("LinkStore.create")(function* (link: Link) {
        const stored = yield* Schema.encodeEffect(Link)(link).pipe(infraError("LinkStore.create"));
        const inserted = yield* links
          .getByName(link.code)
          .create(stored)
          .pipe(withRuntime, infraError("LinkStore.create"));
        if (!inserted) return yield* new CodeTaken({ code: link.code });
      });

      const get = Effect.fn("LinkStore.get")(function* (code: Code) {
        const stored = yield* links
          .getByName(code)
          .get()
          .pipe(withRuntime, infraError("LinkStore.get"));
        if (stored === undefined) return yield* new LinkNotFound({ code });
        return yield* Schema.decodeEffect(Link)(stored).pipe(infraError("LinkStore.get"));
      });

      const clicks = Effect.fn("LinkStore.clicks")(function* (code: Code) {
        return yield* links
          .getByName(code)
          .clicks()
          .pipe(withRuntime, infraError("LinkStore.clicks"));
      });

      const recordClick = Effect.fn("LinkStore.recordClick")(function* (code: Code) {
        const record = links
          .getByName(code)
          .recordClick()
          .pipe(
            withRuntime,
            infraError("LinkStore.recordClick"),
            Effect.catchTag("InfraError", (e) => Effect.logWarning("click not recorded", e)),
          );
        yield* Cloudflare.waitUntil(record).pipe(withRuntime);
      });

      return LinkStore.of({ create, get, recordClick, clicks });
    }),
  );
