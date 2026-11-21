import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type { InfraError } from "../InfraError.ts";
import type { Upload } from "./Upload.ts";

export interface UploadStoreShape {
  readonly put: (upload: Upload, bytes: Uint8Array) => Effect.Effect<void, InfraError>;
}

export class UploadStore extends Context.Service<UploadStore, UploadStoreShape>()(
  "effectlab/UploadStore",
) {}
