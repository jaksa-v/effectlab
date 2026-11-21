import * as Cloudflare from "@alchemy.run/cloudflare";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { Code, Link } from "./Link.ts";
import { CodeTaken, LinkNotFound, LinkStore, StoreError } from "./LinkStore.ts";

const LinkJson = Schema.fromJsonString(Link);
const ClickCount = Schema.NumberFromString.check(Schema.isInt());

const linkKey = (code: Code) => `link:${code}`;
const clicksKey = (code: Code) => `clicks:${code}`;

// KV has no atomic writes, so concurrent creates or clicks on one code can overwrite each other.
export const layer = (kv: Cloudflare.KV.ReadWriteNamespaceClient) =>
  Layer.effect(
    LinkStore,
    Effect.gen(function* () {
      const runtime = yield* RuntimeContext;

      const run = <A, E>(operation: string, effect: Effect.Effect<A, E, RuntimeContext>) =>
        effect.pipe(
          Effect.provideService(RuntimeContext, runtime),
          Effect.mapError((cause) => new StoreError({ operation, cause })),
        );

      const create = Effect.fn("LinkStore.create")(function* (link: Link) {
        const existing = yield* run("get", kv.get(linkKey(link.code)));
        if (existing !== null) return yield* new CodeTaken({ code: link.code });
        const json = yield* run("encode", Schema.encodeEffect(LinkJson)(link));
        yield* run("put", kv.put(linkKey(link.code), json));
      });

      const get = Effect.fn("LinkStore.get")(function* (code: Code) {
        const json = yield* run("get", kv.get(linkKey(code)));
        if (json === null) return yield* new LinkNotFound({ code });
        return yield* run("decode", Schema.decodeEffect(LinkJson)(json));
      });

      const clicks = Effect.fn("LinkStore.clicks")(function* (code: Code) {
        const value = yield* run("get", kv.get(clicksKey(code)));
        if (value === null) return 0;
        return yield* run("decode", Schema.decodeEffect(ClickCount)(value));
      });

      const increment = (code: Code) =>
        Effect.gen(function* () {
          const current = yield* clicks(code);
          yield* run("put", kv.put(clicksKey(code), String(current + 1)));
        }).pipe(Effect.catchTag("StoreError", (e) => Effect.logWarning("click not recorded", e)));

      const recordClick = (code: Code) =>
        Cloudflare.waitUntil(increment(code)).pipe(Effect.provideService(RuntimeContext, runtime));

      return LinkStore.of({ create, get, recordClick, clicks });
    }),
  );
