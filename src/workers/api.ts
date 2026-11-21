import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { handler } from "../Api.ts";
import * as DurableLinkStore from "../links/DurableLinkStore.ts";
import * as CloudflareUploadQueue from "../uploads/CloudflareUploadQueue.ts";
import * as D1JobStore from "../uploads/D1JobStore.ts";
import * as R2UploadStore from "../uploads/R2UploadStore.ts";

export default Cloudflare.Worker(
  "Api",
  { main: import.meta.url },
  Effect.gen(function* () {
    const links = yield* DurableLinkStore.LinkObject;
    const uploads = yield* Cloudflare.R2.ReadWriteBucket(R2UploadStore.Bucket);
    const jobQueue = yield* Cloudflare.Queues.WriteQueue(CloudflareUploadQueue.Queue);
    const jobs = yield* D1JobStore.layer(yield* Cloudflare.D1.QueryDatabase(D1JobStore.Database));
    const services = Layer.mergeAll(
      DurableLinkStore.layer(links),
      R2UploadStore.layer(uploads),
      CloudflareUploadQueue.layer(jobQueue),
      jobs,
    );
    return { fetch: handler.pipe(Effect.provide(services)) };
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        Cloudflare.R2.ReadWriteBucketBinding,
        Cloudflare.Queues.WriteQueueBinding,
        Cloudflare.D1.QueryDatabaseBinding,
      ),
    ),
  ),
);
