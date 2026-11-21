import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { type Upload, UploadId } from "../../src/uploads/Upload.ts";
import { processUpload } from "../../src/uploads/UploadProcessor.ts";
import { UploadNotFound, UploadStore } from "../../src/uploads/UploadStore.ts";
import { fixture } from "../fixtures.ts";

const upload: Upload = {
  id: UploadId.make("00000000-0000-4000-8000-000000000000"),
  contentType: "image/png",
  size: 94,
};

const storeHolding = (bytes: Uint8Array | undefined) =>
  Layer.succeed(
    UploadStore,
    UploadStore.of({
      put: () => Effect.void,
      get: (id) =>
        bytes === undefined ? Effect.fail(new UploadNotFound({ id })) : Effect.succeed(bytes),
    }),
  );

describe("processUpload", () => {
  it.effect("adds the image dimensions to the upload", () =>
    Effect.gen(function* () {
      const processed = yield* processUpload(upload);
      expect(processed).toEqual({ ...upload, width: 5, height: 3 });
    }).pipe(Effect.provide(storeHolding(fixture("5x3.png")))),
  );

  it.effect("fails with UnreadableImage when the header can't be parsed", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(processUpload(upload));
      expect(error._tag).toBe("UnreadableImage");
    }).pipe(Effect.provide(storeHolding(new Uint8Array(8)))),
  );

  it.effect("fails with UploadNotFound when the object is missing", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(processUpload(upload));
      expect(error._tag).toBe("UploadNotFound");
    }).pipe(Effect.provide(storeHolding(undefined))),
  );
});
