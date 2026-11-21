import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as CloudflareUploadQueue from "../uploads/CloudflareUploadQueue.ts";
import * as D1JobStore from "../uploads/D1JobStore.ts";
import * as R2UploadStore from "../uploads/R2UploadStore.ts";
import { handleDeadLetter, handleJob, MAX_RETRIES, sweepStaleJobs } from "../uploads/UploadJobs.ts";

export default Cloudflare.Worker(
  "Processor",
  { main: import.meta.url },
  Effect.gen(function* () {
    const jobQueue = yield* CloudflareUploadQueue.Queue;
    const deadLetterQueue = yield* CloudflareUploadQueue.DeadLetterQueue;
    const uploads = yield* Cloudflare.R2.ReadWriteBucket(R2UploadStore.Bucket);
    const jobWriter = yield* Cloudflare.Queues.WriteQueue(jobQueue);
    const deadLetterWriter = yield* Cloudflare.Queues.WriteQueue(deadLetterQueue);
    const jobs = yield* D1JobStore.layer(yield* Cloudflare.D1.QueryDatabase(D1JobStore.Database));
    const services = Layer.mergeAll(
      R2UploadStore.layer(uploads),
      CloudflareUploadQueue.layer(jobWriter),
      CloudflareUploadQueue.deadLettersLayer(deadLetterWriter),
      jobs,
    );

    yield* Cloudflare.Queues.consumeQueueMessages(
      jobQueue,
      { maxRetries: MAX_RETRIES, deadLetterQueue },
      (messages) =>
        Stream.runForEach(messages, (message) => handleJob(message)).pipe(Effect.provide(services)),
    );

    yield* Cloudflare.Queues.consumeQueueMessages(deadLetterQueue, (messages) =>
      Stream.runForEach(messages, (message) => handleDeadLetter(message)).pipe(
        Effect.provide(services),
      ),
    );

    yield* Cloudflare.Workers.cron("*/5 * * * *", () =>
      sweepStaleJobs().pipe(Effect.provide(services)),
    );

    return {};
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        Cloudflare.Queues.EventSourceLive,
        Cloudflare.Workers.CronEventSourceLive,
        Cloudflare.Queues.WriteQueueBinding,
        Cloudflare.R2.ReadWriteBucketBinding,
        Cloudflare.D1.QueryDatabaseBinding,
      ),
    ),
  ),
);
