import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { handler } from "../src/Api.ts";
import { LinkStore, StoreError } from "../src/LinkStore.ts";

// Runs the handler for one request against whatever LinkStore is in context.
// With a body it's a JSON POST, otherwise a GET.
const call = (path: string, body?: unknown) =>
  Effect.gen(function* () {
    const url = `http://short.test${path}`;
    const request =
      body === undefined
        ? new Request(url)
        : new Request(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          });
    const response = yield* handler.pipe(
      Effect.provideService(HttpServerRequest.HttpServerRequest, HttpServerRequest.fromWeb(request)),
    );
    return HttpServerResponse.toWeb(response);
  });

const json = (response: Response) => Effect.promise((): Promise<unknown> => response.json());

const Created = Schema.Struct({ code: Schema.String, shortUrl: Schema.String });

describe("Api", () => {
  it.effect("creates a link, redirects to it, and counts the click", () =>
    Effect.gen(function* () {
      const created = yield* call("/links", { url: "https://effect.website" });
      expect(created.status).toBe(201);
      const { code, shortUrl } = yield* Schema.decodeUnknownEffect(Created)(yield* json(created));
      expect(shortUrl).toMatch(new RegExp(`/${code}$`));

      const redirect = yield* call(`/${code}`);
      expect(redirect.status).toBe(302);
      expect(redirect.headers.get("location")).toBe("https://effect.website");

      const stats = yield* json(yield* call(`/links/${code}/stats`));
      expect(stats).toMatchObject({ code, url: "https://effect.website", clicks: 1 });
    }).pipe(Effect.provide(LinkStore.layerMemory)),
  );

  it.effect("rejects a non-http URL with 400", () =>
    Effect.gen(function* () {
      const response = yield* call("/links", { url: "ftp://example.com" });
      expect(response.status).toBe(400);
      expect(yield* json(response)).toMatchObject({ error: "InvalidRequest" });
    }).pipe(Effect.provide(LinkStore.layerMemory)),
  );

  it.effect("returns 409 when a requested code is taken", () =>
    Effect.gen(function* () {
      const body = { url: "https://effect.website", code: "mine" };
      expect((yield* call("/links", body)).status).toBe(201);
      const second = yield* call("/links", body);
      expect(second.status).toBe(409);
      expect(yield* json(second)).toMatchObject({ error: "CodeTaken" });
    }).pipe(Effect.provide(LinkStore.layerMemory)),
  );

  it.effect("returns 404 for unknown codes and paths", () =>
    Effect.gen(function* () {
      expect((yield* call("/nope")).status).toBe(404);
      expect((yield* call("/links/nope/stats")).status).toBe(404);
      expect((yield* call("/not/a/route")).status).toBe(404);
    }).pipe(Effect.provide(LinkStore.layerMemory)),
  );

  it.effect("maps a store failure to 500", () =>
    Effect.gen(function* () {
      const response = yield* call("/abcd");
      expect(response.status).toBe(500);
      expect(yield* json(response)).toEqual({ error: "InternalError" });
    }).pipe(Effect.provide(failingStore)),
  );
});

// Every operation fails as if the backend were down.
const failingStore = Layer.succeed(
  LinkStore,
  LinkStore.of({
    create: () => Effect.fail(new StoreError({ operation: "put", cause: new Error("down") })),
    get: () => Effect.fail(new StoreError({ operation: "get", cause: new Error("down") })),
    recordClick: () => Effect.void,
    clicks: () => Effect.fail(new StoreError({ operation: "get", cause: new Error("down") })),
  }),
);
