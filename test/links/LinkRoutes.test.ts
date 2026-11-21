import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { LinkStore } from "../../src/links/LinkStore.ts";
import { InfraError } from "../../src/InfraError.ts";
import { JobStore } from "../../src/uploads/JobStore.ts";
import { UploadQueue } from "../../src/uploads/UploadQueue.ts";
import { UploadNotFound, UploadStore } from "../../src/uploads/UploadStore.ts";
import { call, json, postJson } from "../http.ts";

const Created = Schema.Struct({ code: Schema.String, shortUrl: Schema.String });

const unusedUploads = Layer.mergeAll(
  JobStore.layerMemory,
  Layer.succeed(
    UploadStore,
    UploadStore.of({
      put: () => Effect.void,
      get: (id) => Effect.fail(new UploadNotFound({ id })),
    }),
  ),
  Layer.succeed(UploadQueue, UploadQueue.of({ enqueue: () => Effect.void })),
);

const stores = Layer.mergeAll(LinkStore.layerMemory, unusedUploads);

const storeDown = () =>
  Effect.fail(new InfraError({ operation: "test", cause: new Error("down") }));

const failingStores = Layer.mergeAll(
  unusedUploads,
  Layer.succeed(
    LinkStore,
    LinkStore.of({
      create: storeDown,
      get: storeDown,
      recordClick: () => Effect.void,
      clicks: storeDown,
    }),
  ),
);

describe("LinkRoutes", () => {
  it.effect("creates a link, redirects to it, and counts the click", () =>
    Effect.gen(function* () {
      const created = yield* postJson("/links", { url: "https://effect.website" });
      expect(created.status).toBe(201);
      const { code, shortUrl } = yield* Schema.decodeUnknownEffect(Created)(yield* json(created));
      expect(shortUrl).toMatch(new RegExp(`/${code}$`));

      const redirect = yield* call(`/${code}`);
      expect(redirect.status).toBe(302);
      expect(redirect.headers.get("location")).toBe("https://effect.website");

      const stats = yield* json(yield* call(`/links/${code}/stats`));
      expect(stats).toMatchObject({ code, url: "https://effect.website", clicks: 1 });
    }).pipe(Effect.provide(stores)),
  );

  it.effect("rejects a non-http URL with 400", () =>
    Effect.gen(function* () {
      const response = yield* postJson("/links", { url: "ftp://example.com" });
      expect(response.status).toBe(400);
      expect(yield* json(response)).toMatchObject({ error: "InvalidRequest" });
    }).pipe(Effect.provide(stores)),
  );

  it.effect("rejects malformed JSON with 400", () =>
    Effect.gen(function* () {
      const response = yield* call("/links", { method: "POST", body: "not json" });
      expect(response.status).toBe(400);
      expect(yield* json(response)).toMatchObject({ error: "InvalidRequest" });
    }).pipe(Effect.provide(stores)),
  );

  it.effect("returns 409 when a requested code is taken", () =>
    Effect.gen(function* () {
      const body = { url: "https://effect.website", code: "mine" };
      expect((yield* postJson("/links", body)).status).toBe(201);
      const second = yield* postJson("/links", body);
      expect(second.status).toBe(409);
      expect(yield* json(second)).toMatchObject({ error: "CodeTaken" });
    }).pipe(Effect.provide(stores)),
  );

  it.effect("returns 404 for unknown codes and paths", () =>
    Effect.gen(function* () {
      expect((yield* call("/nope")).status).toBe(404);
      expect((yield* call("/links/nope/stats")).status).toBe(404);
      expect((yield* call("/not/a/route")).status).toBe(404);
    }).pipe(Effect.provide(stores)),
  );

  it.effect("maps a store failure to 500", () =>
    Effect.gen(function* () {
      const response = yield* call("/abcd");
      expect(response.status).toBe(500);
      expect(yield* json(response)).toEqual({ error: "InternalError" });
    }).pipe(Effect.provide(failingStores)),
  );
});
