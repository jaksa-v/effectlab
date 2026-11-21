import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { detectImageType } from "./ImageHeader.ts";
import { JobStore, toUpload } from "./JobStore.ts";
import { UnsupportedMediaType, UploadId } from "./Upload.ts";
import { UploadQueue } from "./UploadQueue.ts";
import { UploadStore } from "./UploadStore.ts";

export const MAX_UPLOAD_SIZE = ByteSize.mebibytes(10);

export const create = Effect.fn("UploadRoutes.create")(function* () {
  const jobs = yield* JobStore;
  const store = yield* UploadStore;
  const queue = yield* UploadQueue;
  const request = yield* HttpServerRequest.HttpServerRequest;
  const body = yield* request.arrayBuffer.pipe(
    Effect.provideService(HttpServerRequest.MaxBodySize, MAX_UPLOAD_SIZE),
  );
  const bytes = new Uint8Array(body);

  const contentType = detectImageType(bytes);
  if (contentType === undefined) return yield* new UnsupportedMediaType();

  const upload = { id: UploadId.make(crypto.randomUUID()), contentType, size: bytes.byteLength };
  const job = yield* jobs.create(upload);
  yield* store.put(upload, bytes);
  yield* queue.enqueue(upload);
  return HttpServerResponse.jsonUnsafe(job, { status: 201 });
});

export const status = Effect.fn("UploadRoutes.status")(function* (id: UploadId) {
  const jobs = yield* JobStore;
  return HttpServerResponse.jsonUnsafe(yield* jobs.get(id));
});

export const retry = Effect.fn("UploadRoutes.retry")(function* (id: UploadId) {
  const jobs = yield* JobStore;
  const queue = yield* UploadQueue;
  const job = yield* jobs.restart(id);
  yield* queue.enqueue(toUpload(job));
  return HttpServerResponse.jsonUnsafe(job, { status: 202 });
});
