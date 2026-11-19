import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import { handler } from "./Api.ts";
import { LinkStore } from "./LinkStore.ts";

export const Links = Cloudflare.KV.Namespace("Links");

// The outer Effect is the setup phase: it binds resources (at deploy) and gets
// their clients (at runtime). `fetch` runs per request.
export default Cloudflare.Worker(
  "Api",
  { main: import.meta.url },
  Effect.gen(function* () {
    const kv = yield* Cloudflare.KV.ReadWriteNamespace(Links);
    return {
      fetch: handler.pipe(Effect.provide(LinkStore.layerKv(kv))),
    };
  }).pipe(Effect.provide(Cloudflare.KV.ReadWriteNamespaceBinding)),
);
