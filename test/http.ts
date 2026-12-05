import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Redacted from "effect/Redacted";
import { ApiToken } from "../src/Auth.ts";
import { handleErrors, type SharedError } from "../src/Http.ts";

const TOKEN = "test-token";

export const client = <E extends SharedError, R, RApp>(
  app: Effect.Effect<Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>, never, RApp>,
) => {
  const call = (path: string, init?: RequestInit) =>
    Effect.gen(function* () {
      const handle = yield* app;
      // Authorized by default; pass an explicit authorization header to test otherwise.
      const headers = new Headers(init?.headers);
      if (!headers.has("authorization")) headers.set("authorization", `Bearer ${TOKEN}`);
      const request = HttpServerRequest.fromWeb(
        new Request(`http://effectlab.test${path}`, { ...init, headers }),
      );
      const response = yield* handleErrors(handle).pipe(
        Effect.provideService(HttpServerRequest.HttpServerRequest, request),
        Effect.provideService(ApiToken, Redacted.make(TOKEN)),
      );
      return HttpServerResponse.toWeb(response);
    }).pipe(Effect.scoped);

  const postJson = (path: string, body: unknown) =>
    call(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  return { call, postJson };
};

export const json = (response: Response) => Effect.promise((): Promise<unknown> => response.json());
