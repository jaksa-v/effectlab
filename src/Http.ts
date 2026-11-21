import * as Effect from "effect/Effect";
import type * as HttpServerError from "effect/http/HttpServerError";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import type * as Schema from "effect/Schema";
import type { InfraError } from "./InfraError.ts";

export const errorResponse = (status: number, error: string, message?: string) =>
  HttpServerResponse.jsonUnsafe(message === undefined ? { error } : { error, message }, { status });

export type SharedError = InfraError | Schema.SchemaError | HttpServerError.HttpServerError;

const toResponse = (error: SharedError) => {
  switch (error._tag) {
    case "SchemaError":
      return Effect.succeed(errorResponse(400, "InvalidRequest", error.message));
    case "HttpServerError":
      switch (error.reason._tag) {
        case "RouteNotFound":
          return Effect.succeed(errorResponse(404, "NotFound"));
        case "RequestParseError":
          return Effect.succeed(
            error.reason.reason === "BodyTooLarge"
              ? errorResponse(413, "PayloadTooLarge")
              : errorResponse(400, "InvalidRequest", "unreadable request body"),
          );
        default:
          return Effect.logError("request failed", error).pipe(
            Effect.as(errorResponse(500, "InternalError")),
          );
      }
    case "InfraError":
      return Effect.logError("infrastructure failure", error).pipe(
        Effect.as(errorResponse(500, "InternalError")),
      );
  }
};

export const handleErrors = <E extends SharedError, R>(
  handle: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
) => Effect.catch(handle, toResponse);
