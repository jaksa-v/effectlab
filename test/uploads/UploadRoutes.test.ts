import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import { InfraError } from "../../src/InfraError.ts";
import { JobStore } from "../../src/uploads/JobStore.ts";
import { Job, toUpload, type Upload } from "../../src/uploads/Upload.ts";
import * as UploadRoutes from "../../src/uploads/UploadRoutes.ts";
import { UploadQueue } from "../../src/uploads/UploadQueue.ts";
import { UploadNotFound, UploadStore } from "../../src/uploads/UploadStore.ts";
import { fixture } from "../fixtures.ts";
import { sqliteJobStore } from "../sqlite.ts";
import { client, json } from "../http.ts";

const { call } = client(HttpRouter.toHttpEffect(UploadRoutes.routes));

const PNG = fixture("5x3.png");

const upload = (body: Uint8Array) => call("/uploads", { method: "POST", body });

const uploadPng = Effect.gen(function* () {
  const response = yield* upload(PNG);
  expect(response.status).toBe(201);
  return yield* Schema.decodeUnknownEffect(Job)(yield* json(response));
});

interface Recorded {
  readonly stored: Ref.Ref<ReadonlyArray<Upload>>;
  readonly enqueued: Ref.Ref<ReadonlyArray<Upload>>;
}

const withRecorders = <A, E, R>(
  test: (recorded: Recorded) => Effect.Effect<A, E, R>,
  { queue = "ok" }: { readonly queue?: "ok" | "down" } = {},
) =>
  Effect.gen(function* () {
    const stored = yield* Ref.make<ReadonlyArray<Upload>>([]);
    const enqueued = yield* Ref.make<ReadonlyArray<Upload>>([]);
    const append = (ref: Ref.Ref<ReadonlyArray<Upload>>) => (upload: Upload) =>
      Ref.update(ref, (all) => [...all, upload]);
    const services = Layer.mergeAll(
      sqliteJobStore,
      Layer.succeed(
        UploadStore,
        UploadStore.of({
          put: append(stored),
          get: (id) => Effect.fail(new UploadNotFound({ id })),
        }),
      ),
      Layer.succeed(
        UploadQueue,
        UploadQueue.of({
          enqueue:
            queue === "ok"
              ? append(enqueued)
              : () => Effect.fail(new InfraError({ operation: "enqueue", cause: "down" })),
        }),
      ),
    );
    return yield* test({ stored, enqueued }).pipe(Effect.provide(services));
  });

describe("UploadRoutes", () => {
  it.effect("records a received job, stores the image and enqueues it", () =>
    withRecorders(({ stored, enqueued }) =>
      Effect.gen(function* () {
        const job = yield* uploadPng;
        expect(job).toMatchObject({ contentType: "image/png", size: PNG.byteLength });
        expect(job.status).toBe("received");
        expect(yield* Ref.get(stored)).toEqual([toUpload(job)]);
        expect(yield* Ref.get(enqueued)).toEqual([toUpload(job)]);

        const status = yield* call(`/uploads/${job.id}`);
        expect(status.status).toBe(200);
        expect(yield* json(status)).toEqual(job);
      }),
    ),
  );

  it.effect("still accepts the upload when enqueueing fails", () =>
    withRecorders(
      ({ stored }) =>
        Effect.gen(function* () {
          const job = yield* uploadPng;
          expect(job.status).toBe("received");
          expect(yield* Ref.get(stored)).toEqual([toUpload(job)]);
        }),
      { queue: "down" },
    ),
  );

  it.effect("returns 404 for an unknown or malformed upload id", () =>
    withRecorders(() =>
      Effect.gen(function* () {
        expect((yield* call(`/uploads/${crypto.randomUUID()}`)).status).toBe(404);
        expect((yield* call("/uploads/not-a-uuid")).status).toBe(404);
        expect((yield* call("/uploads/not-a-uuid/retry", { method: "POST" })).status).toBe(404);
      }),
    ),
  );

  it.effect("re-enqueues a failed upload on retry", () =>
    withRecorders(({ enqueued }) =>
      Effect.gen(function* () {
        const job = yield* uploadPng;
        yield* (yield* JobStore).fail(job.id, "boom");
        expect(yield* json(yield* call(`/uploads/${job.id}`))).toMatchObject({
          status: "failed",
          error: "boom",
        });

        const retried = yield* call(`/uploads/${job.id}/retry`, { method: "POST" });
        expect(retried.status).toBe(202);
        expect(yield* json(retried)).toEqual(job);
        expect(yield* Ref.get(enqueued)).toEqual([toUpload(job), toUpload(job)]);
      }),
    ),
  );

  it.effect("refuses to retry an upload that hasn't failed with 409", () =>
    withRecorders(() =>
      Effect.gen(function* () {
        const job = yield* uploadPng;
        const response = yield* call(`/uploads/${job.id}/retry`, { method: "POST" });
        expect(response.status).toBe(409);
      }),
    ),
  );

  it.effect("rejects bytes that aren't a supported image with 415", () =>
    withRecorders(({ stored, enqueued }) =>
      Effect.gen(function* () {
        const response = yield* upload(new TextEncoder().encode("not an image"));
        expect(response.status).toBe(415);
        expect(yield* Ref.get(stored)).toEqual([]);
        expect(yield* Ref.get(enqueued)).toEqual([]);
      }),
    ),
  );

  it.effect("rejects bodies over the size limit with 413", () =>
    withRecorders(({ stored, enqueued }) =>
      Effect.gen(function* () {
        const tooBig = new Uint8Array(10 * 1024 * 1024 + 1);
        tooBig.set(PNG);
        const response = yield* upload(tooBig);
        expect(response.status).toBe(413);
        expect(yield* Ref.get(stored)).toEqual([]);
        expect(yield* Ref.get(enqueued)).toEqual([]);
      }),
    ),
  );
});
