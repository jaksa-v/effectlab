import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import type * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Redacted from "effect/Redacted";
import { errorResponse } from "./Http.ts";

export class ApiToken extends Context.Service<ApiToken, Redacted.Redacted<string>>()(
  "effectlab/ApiToken",
) {}

export const authorized =
  <E, R>(
    handler: (
      request: HttpServerRequest.HttpServerRequest,
    ) => Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
  ) =>
  (request: HttpServerRequest.HttpServerRequest) =>
    Effect.gen(function* () {
      const token = yield* ApiToken;
      if (request.headers["authorization"] !== `Bearer ${Redacted.value(token)}`) {
        return errorResponse(401, "Unauthorized");
      }
      return yield* handler(request);
    });
