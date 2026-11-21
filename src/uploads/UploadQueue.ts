import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type { InfraError } from "../InfraError.ts";
import type { Upload } from "./Upload.ts";

export interface UploadQueueShape {
  readonly enqueue: (upload: Upload) => Effect.Effect<void, InfraError>;
}

export class UploadQueue extends Context.Service<UploadQueue, UploadQueueShape>()(
  "effectlab/UploadQueue",
) {}
