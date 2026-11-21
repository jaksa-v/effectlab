import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Schema from "effect/Schema";
import { errorResponse } from "../Http.ts";
import { detectImageType } from "./ImageHeader.ts";
import { JobStore } from "./JobStore.ts";
import { toUpload, type Upload, UploadId } from "./Upload.ts";
import { UploadQueue } from "./UploadQueue.ts";
import { UploadStore } from "./UploadStore.ts";

const MAX_UPLOAD_SIZE = ByteSize.mebibytes(10);

const IdParams = Schema.Struct({ id: UploadId });

class UnsupportedMediaType extends Schema.TaggedError<UnsupportedMediaType>()(
  "UnsupportedMediaType",
  {},
) {}

const notFound = () => Effect.succeed(errorResponse(404, "NotFound"));

const enqueue = Effect.fn("UploadRoutes.enqueue")(function* (upload: Upload) {
  const queue = yield* UploadQueue;
  yield* queue
    .enqueue(upload)
    .pipe(
      Effect.catchTag("InfraError", (error) =>
        Effect.logWarning("enqueue failed, the stale-job sweep will retry it", error),
      ),
    );
});

const create = Effect.fn("UploadRoutes.create")(
  function* (request: HttpServerRequest.HttpServerRequest) {
    const jobs = yield* JobStore;
    const store = yield* UploadStore;
    const body = yield* request.arrayBuffer.pipe(
      Effect.provideService(HttpServerRequest.MaxBodySize, MAX_UPLOAD_SIZE),
    );
    const bytes = new Uint8Array(body);

    const contentType = detectImageType(bytes);
    if (contentType === undefined) return yield* new UnsupportedMediaType();

    const upload = { id: UploadId.make(crypto.randomUUID()), contentType, size: bytes.byteLength };
    const job = yield* jobs.create(upload);
    yield* store.put(upload, bytes);
    yield* enqueue(upload);
    return HttpServerResponse.jsonUnsafe(job, { status: 201 });
  },
  Effect.catchTag("UnsupportedMediaType", () =>
    Effect.succeed(errorResponse(415, "UnsupportedMediaType", "expected a PNG, JPEG, GIF or WebP")),
  ),
);

const status = Effect.fn("UploadRoutes.status")(
  function* () {
    const jobs = yield* JobStore;
    const { id } = yield* HttpRouter.schemaPathParams(IdParams);
    return HttpServerResponse.jsonUnsafe(yield* jobs.get(id));
  },
  Effect.catchTags({ SchemaError: notFound, JobNotFound: notFound }),
);

const retry = Effect.fn("UploadRoutes.retry")(
  function* () {
    const jobs = yield* JobStore;
    const { id } = yield* HttpRouter.schemaPathParams(IdParams);
    const job = yield* jobs.restart(id);
    yield* enqueue(toUpload(job));
    return HttpServerResponse.jsonUnsafe(job, { status: 202 });
  },
  Effect.catchTags({
    SchemaError: notFound,
    JobNotFound: notFound,
    JobNotFailed: () =>
      Effect.succeed(errorResponse(409, "JobNotFailed", "only failed uploads can be retried")),
  }),
);

export const routes = HttpRouter.addAll([
  HttpRouter.route("POST", "/uploads", create),
  HttpRouter.route("GET", "/uploads/:id", status),
  HttpRouter.route("POST", "/uploads/:id/retry", retry),
]);
