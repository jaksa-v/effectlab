import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import { LinkStore } from "../../src/links/LinkStore.ts";
import type { Upload } from "../../src/uploads/Upload.ts";
import { UploadStore } from "../../src/uploads/UploadStore.ts";
import { call, json } from "../http.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

const upload = (body: Uint8Array) => call("/uploads", { method: "POST", body });

const withRecordingStore = <A, E, R>(
  test: (stored: Ref.Ref<ReadonlyArray<Upload>>) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const stored = yield* Ref.make<ReadonlyArray<Upload>>([]);
    const store = Layer.succeed(
      UploadStore,
      UploadStore.of({ put: (upload) => Ref.update(stored, (all) => [...all, upload]) }),
    );
    return yield* test(stored).pipe(Effect.provide(Layer.mergeAll(LinkStore.layerMemory, store)));
  });

describe("UploadRoutes", () => {
  it.effect("stores an image and returns its metadata", () =>
    withRecordingStore((stored) =>
      Effect.gen(function* () {
        const response = yield* upload(PNG);
        expect(response.status).toBe(201);
        const body = yield* json(response);
        expect(body).toMatchObject({ contentType: "image/png", size: PNG.byteLength });
        expect(yield* Ref.get(stored)).toEqual([body]);
      }),
    ),
  );

  it.effect("rejects bytes that aren't a supported image with 415", () =>
    withRecordingStore((stored) =>
      Effect.gen(function* () {
        const response = yield* upload(new TextEncoder().encode("not an image"));
        expect(response.status).toBe(415);
        expect(yield* Ref.get(stored)).toEqual([]);
      }),
    ),
  );

  it.effect("rejects bodies over the size limit with 413", () =>
    withRecordingStore((stored) =>
      Effect.gen(function* () {
        const tooBig = new Uint8Array(10 * 1024 * 1024 + 1);
        tooBig.set(PNG);
        const response = yield* upload(tooBig);
        expect(response.status).toBe(413);
        expect(yield* Ref.get(stored)).toEqual([]);
      }),
    ),
  );
});
