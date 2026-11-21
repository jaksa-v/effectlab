import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import type { StoreError } from "../StoreError.ts";
import type { Upload, UploadId } from "./Upload.ts";

export interface UploadStoreShape {
  readonly put: (upload: Upload, bytes: Uint8Array) => Effect.Effect<void, StoreError>;
}

export class UploadStore extends Context.Service<UploadStore, UploadStoreShape>()(
  "effectlab/UploadStore",
) {
  static readonly layerMemory = Layer.effect(
    UploadStore,
    Effect.gen(function* () {
      const objects = yield* Ref.make<ReadonlyMap<UploadId, Uint8Array>>(new Map());
      const put = (upload: Upload, bytes: Uint8Array) =>
        Ref.update(objects, (map) => new Map(map).set(upload.id, bytes));
      return UploadStore.of({ put });
    }),
  );
}
