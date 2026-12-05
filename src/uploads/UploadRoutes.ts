import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Schema from "effect/Schema";
import { authorized } from "../Auth.ts";
import { errorResponse } from "../Http.ts";
import { JobStore } from "./JobStore.ts";
import { UploadId } from "./Upload.ts";
import { acceptUpload, retryUpload } from "./UploadJobs.ts";

const MAX_UPLOAD_SIZE = ByteSize.mebibytes(10);

const IdParams = Schema.Struct({ id: UploadId });

const notFound = () => Effect.succeed(errorResponse(404, "NotFound"));

const create = Effect.fn("UploadRoutes.create")(
  function* (request: HttpServerRequest.HttpServerRequest) {
    const body = yield* request.arrayBuffer.pipe(
      Effect.provideService(HttpServerRequest.MaxBodySize, MAX_UPLOAD_SIZE),
    );
    const job = yield* acceptUpload(new Uint8Array(body));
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
    const { id } = yield* HttpRouter.schemaPathParams(IdParams);
    const job = yield* retryUpload(id);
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
  HttpRouter.route("POST", "/uploads", authorized(create)),
  HttpRouter.route("GET", "/uploads/:id", authorized(status)),
  HttpRouter.route("POST", "/uploads/:id/retry", authorized(retry)),
]);
