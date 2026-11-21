import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { detectImageType } from "./ImageHeader.ts";
import { UnsupportedMediaType, UploadId } from "./Upload.ts";
import { UploadQueue } from "./UploadQueue.ts";
import { UploadStore } from "./UploadStore.ts";

export const MAX_UPLOAD_SIZE = ByteSize.mebibytes(10);

export const create = Effect.fn("UploadRoutes.create")(function* () {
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
  yield* store.put(upload, bytes);
  yield* queue.enqueue(upload);
  return HttpServerResponse.jsonUnsafe(upload, { status: 201 });
});
