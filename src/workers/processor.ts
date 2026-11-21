import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as CloudflareUploadQueue from "../uploads/CloudflareUploadQueue.ts";
import * as R2UploadStore from "../uploads/R2UploadStore.ts";
import { Upload } from "../uploads/Upload.ts";
import { processUpload } from "../uploads/UploadProcessor.ts";

const decodeUpload = Schema.decodeUnknownEffect(Upload);

export default Cloudflare.Worker(
  "Processor",
  { main: import.meta.url },
  Effect.gen(function* () {
    const jobs = yield* CloudflareUploadQueue.Queue;
    const uploads = yield* Cloudflare.R2.ReadWriteBucket(R2UploadStore.Bucket);
    yield* Cloudflare.Queues.consumeQueueMessages(jobs, (messages) =>
      Stream.runForEach(messages, (message) =>
        decodeUpload(message.body).pipe(
          Effect.flatMap(processUpload),
          Effect.flatMap((processed) => Effect.logInfo("processed upload", processed)),
          Effect.provide(R2UploadStore.layer(uploads)),
        ),
      ),
    );
    return {};
  }).pipe(
    Effect.provide(
      Layer.mergeAll(Cloudflare.Queues.EventSourceLive, Cloudflare.R2.ReadWriteBucketBinding),
    ),
  ),
);
