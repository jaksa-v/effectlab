import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { handler } from "./Api.ts";
import * as DurableLinkStore from "./links/DurableLinkStore.ts";
import * as R2UploadStore from "./uploads/R2UploadStore.ts";

export default Cloudflare.Worker(
  "Api",
  { main: import.meta.url },
  Effect.gen(function* () {
    const links = yield* DurableLinkStore.LinkObject;
    const uploads = yield* Cloudflare.R2.ReadWriteBucket(R2UploadStore.Bucket);
    const stores = Layer.mergeAll(DurableLinkStore.layer(links), R2UploadStore.layer(uploads));
    return { fetch: handler.pipe(Effect.provide(stores)) };
  }).pipe(Effect.provide(Cloudflare.R2.ReadWriteBucketBinding)),
);
