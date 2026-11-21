import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { InfraError } from "../InfraError.ts";
import { type Upload, UploadId } from "./Upload.ts";

export class UploadNotFound extends Schema.TaggedError<UploadNotFound>()("UploadNotFound", {
  id: UploadId,
}) {}

export interface UploadStoreShape {
  readonly put: (upload: Upload, bytes: Uint8Array) => Effect.Effect<void, InfraError>;
  readonly get: (id: UploadId) => Effect.Effect<Uint8Array, UploadNotFound | InfraError>;
}

export class UploadStore extends Context.Service<UploadStore, UploadStoreShape>()(
  "effectlab/UploadStore",
) {}
