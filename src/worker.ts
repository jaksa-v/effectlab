import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import { handler } from "./Api.ts";
import * as KvLinkStore from "./KvLinkStore.ts";

const Links = Cloudflare.KV.Namespace("Links");

export default Cloudflare.Worker(
  "Api",
  { main: import.meta.url },
  Effect.gen(function* () {
    const kv = yield* Cloudflare.KV.ReadWriteNamespace(Links);
    return { fetch: handler.pipe(Effect.provide(KvLinkStore.layer(kv))) };
  }).pipe(Effect.provide(Cloudflare.KV.ReadWriteNamespaceBinding)),
);
