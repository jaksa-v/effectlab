import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { handleErrors, type SharedError } from "../src/Http.ts";

export const client = <E extends SharedError, R, RApp>(
  app: Effect.Effect<Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>, never, RApp>,
) => {
  const call = (path: string, init?: RequestInit) =>
    Effect.gen(function* () {
      const handle = yield* app;
      const request = HttpServerRequest.fromWeb(new Request(`http://effectlab.test${path}`, init));
      const response = yield* handleErrors(handle).pipe(
        Effect.provideService(HttpServerRequest.HttpServerRequest, request),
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
