import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as CloudflareUploadQueue from "../uploads/CloudflareUploadQueue.ts";
import * as R2UploadStore from "../uploads/R2UploadStore.ts";
import { handleJob, MAX_RETRIES } from "../uploads/UploadJobs.ts";

export default Cloudflare.Worker(
  "Processor",
  { main: import.meta.url },
  Effect.gen(function* () {
    const jobs = yield* CloudflareUploadQueue.Queue;
    const deadLetters = yield* CloudflareUploadQueue.DeadLetterQueue;
    const uploads = yield* Cloudflare.R2.ReadWriteBucket(R2UploadStore.Bucket);
    const deadLetterWriter = yield* Cloudflare.Queues.WriteQueue(deadLetters);
    const services = Layer.mergeAll(
      R2UploadStore.layer(uploads),
      CloudflareUploadQueue.deadLettersLayer(deadLetterWriter),
    );

    yield* Cloudflare.Queues.consumeQueueMessages(
      jobs,
      { maxRetries: MAX_RETRIES, deadLetterQueue: deadLetters },
      (messages) =>
        Stream.runForEach(messages, (message) => handleJob(message)).pipe(Effect.provide(services)),
    );

    yield* Cloudflare.Queues.consumeQueueMessages(deadLetters, (messages) =>
      Stream.runForEach(messages, (message) =>
        Effect.logError("upload job failed permanently", {
          body: message.body,
          attempts: message.attempts,
        }),
      ),
    );

    return {};
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        Cloudflare.Queues.EventSourceLive,
        Cloudflare.Queues.WriteQueueBinding,
        Cloudflare.R2.ReadWriteBucketBinding,
      ),
    ),
  ),
);
