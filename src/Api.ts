import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { Code } from "./links/Link.ts";
import * as LinkRoutes from "./links/LinkRoutes.ts";
import { UploadId } from "./uploads/Upload.ts";
import * as UploadRoutes from "./uploads/UploadRoutes.ts";

const decodeCode = Schema.decodeOption(Code);
const decodeUploadId = Schema.decodeOption(UploadId);

const errorResponse = (status: number, error: string, message?: string) =>
  HttpServerResponse.jsonUnsafe(message === undefined ? { error } : { error, message }, { status });

export const handler = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const url = Option.getOrUndefined(HttpServerRequest.toURL(request));
  if (url === undefined) return errorResponse(400, "InvalidRequest", "unparseable URL");

  if (request.method === "POST") {
    if (url.pathname === "/links") return yield* LinkRoutes.create(url.origin);
    if (url.pathname === "/uploads") return yield* UploadRoutes.create();
    const retryId = decodeUploadId(/^\/uploads\/([^/]+)\/retry$/.exec(url.pathname)?.[1] ?? "");
    if (Option.isSome(retryId)) return yield* UploadRoutes.retry(retryId.value);
  }
  if (request.method === "GET") {
    const uploadId = decodeUploadId(/^\/uploads\/([^/]+)$/.exec(url.pathname)?.[1] ?? "");
    if (Option.isSome(uploadId)) return yield* UploadRoutes.status(uploadId.value);
    const statsPath = /^\/links\/([^/]+)\/stats$/.exec(url.pathname);
    const code = decodeCode(statsPath?.[1] ?? url.pathname.slice(1));
    if (Option.isSome(code)) {
      return yield* statsPath ? LinkRoutes.stats(code.value) : LinkRoutes.redirect(code.value);
    }
  }
  return errorResponse(404, "NotFound");
}).pipe(
  Effect.catchTags({
    SchemaError: (e) => Effect.succeed(errorResponse(400, "InvalidRequest", e.message)),
    CodeTaken: (e) => Effect.succeed(errorResponse(409, "CodeTaken", `code "${e.code}" is taken`)),
    LinkNotFound: () => Effect.succeed(errorResponse(404, "NotFound")),
    JobNotFound: () => Effect.succeed(errorResponse(404, "NotFound")),
    JobNotFailed: () =>
      Effect.succeed(errorResponse(409, "JobNotFailed", "only failed uploads can be retried")),
    UnsupportedMediaType: () =>
      Effect.succeed(
        errorResponse(415, "UnsupportedMediaType", "expected a PNG, JPEG, GIF or WebP"),
      ),
    HttpServerError: (e) =>
      Effect.succeed(
        e.reason._tag === "RequestParseError" && e.reason.reason === "BodyTooLarge"
          ? errorResponse(413, "PayloadTooLarge")
          : errorResponse(400, "InvalidRequest", "unreadable request body"),
      ),
    InfraError: (e) =>
      Effect.logError("infrastructure failure", e).pipe(
        Effect.as(errorResponse(500, "InternalError")),
      ),
  }),
);
