import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";
import type { InfraError } from "../InfraError.ts";
import { readDimensions } from "./ImageHeader.ts";
import { JobStore } from "./JobStore.ts";
import { Upload, UploadId } from "./Upload.ts";
import { DeadLetters, UploadQueue } from "./UploadQueue.ts";
import { UploadStore } from "./UploadStore.ts";

export interface JobMessage {
  readonly body: unknown;
  readonly attempts: number;
  ack(): void;
  retry(options: { delaySeconds: number }): void;
}

class UnreadableImage extends Schema.TaggedError<UnreadableImage>()("UnreadableImage", {
  id: UploadId,
}) {}

export const MAX_RETRIES = 5;
const BASE_DELAY_SECONDS = 5;
const MAX_DELAY_SECONDS = 300;
export const STALE_AFTER_MILLIS = 10 * 60 * 1000;

export const backoffSeconds = (attempts: number, random: number) => {
  const ceiling = Math.min(MAX_DELAY_SECONDS, BASE_DELAY_SECONDS * 2 ** (attempts - 1));
  return Math.ceil(ceiling / 2 + (random * ceiling) / 2);
};

const decodeUpload = Schema.decodeUnknownEffect(Upload);

const retry = (message: JobMessage, cause: InfraError) =>
  Effect.gen(function* () {
    const delaySeconds = backoffSeconds(message.attempts, yield* Random.next);
    yield* Effect.logWarning("upload job failed, retrying", {
      attempts: message.attempts,
      delaySeconds,
      cause,
    });
    message.retry({ delaySeconds });
  });

const deadLetter = (message: JobMessage, reason: string) =>
  Effect.gen(function* () {
    const deadLetters = yield* DeadLetters;
    yield* Effect.logWarning("unprocessable message, dead-lettering", { reason });
    yield* deadLetters.send(message.body);
    message.ack();
  });

const failJob = (message: JobMessage, id: UploadId, reason: string) =>
  Effect.gen(function* () {
    const jobs = yield* JobStore;
    yield* Effect.logWarning("upload job failed", { id, reason });
    yield* jobs.fail(id, reason);
    message.ack();
  });

export const handleJob = Effect.fn("handleJob")(function* (message: JobMessage) {
  const jobs = yield* JobStore;
  const store = yield* UploadStore;
  yield* Effect.gen(function* () {
    const upload = yield* decodeUpload(message.body);
    const bytes = yield* store.get(upload.id);
    const dimensions = readDimensions(bytes, upload.contentType);
    if (dimensions === undefined) return yield* new UnreadableImage({ id: upload.id });
    yield* jobs.complete(upload.id, dimensions);
    message.ack();
  }).pipe(
    Effect.catchTags({
      SchemaError: (error) => deadLetter(message, error.message),
      UploadNotFound: ({ id }) => failJob(message, id, "upload not found"),
      UnreadableImage: ({ id }) => failJob(message, id, "unreadable image header"),
    }),
    Effect.catchTag("InfraError", (cause) => retry(message, cause)),
  );
});

export const handleDeadLetter = Effect.fn("handleDeadLetter")(function* (message: JobMessage) {
  yield* decodeUpload(message.body).pipe(
    Effect.flatMap((upload) => failJob(message, upload.id, "retries exhausted")),
    Effect.catchTags({
      SchemaError: () =>
        Effect.logError("discarding unprocessable message", { body: message.body }).pipe(
          Effect.map(() => message.ack()),
        ),
      InfraError: (cause) => retry(message, cause),
    }),
  );
});

export const sweepStaleJobs = Effect.fn("sweepStaleJobs")(function* () {
  const jobs = yield* JobStore;
  const queue = yield* UploadQueue;
  const now = yield* Clock.currentTimeMillis;
  const stale = yield* jobs.claimStale(now - STALE_AFTER_MILLIS);
  if (stale.length === 0) return;
  yield* Effect.logWarning("re-enqueueing stale upload jobs", { ids: stale.map(({ id }) => id) });
  yield* Effect.forEach(stale, queue.enqueue, { discard: true });
});
