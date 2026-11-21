import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { InfraError } from "../InfraError.ts";
import type { Dimensions } from "./ImageHeader.ts";
import { type Job, type Upload, UploadId } from "./Upload.ts";

export class JobNotFound extends Schema.TaggedError<JobNotFound>()("JobNotFound", {
  id: UploadId,
}) {}

export class JobNotFailed extends Schema.TaggedError<JobNotFailed>()("JobNotFailed", {
  id: UploadId,
}) {}

export interface JobStoreShape {
  readonly create: (upload: Upload) => Effect.Effect<Job, InfraError>;
  readonly get: (id: UploadId) => Effect.Effect<Job, JobNotFound | InfraError>;
  readonly complete: (id: UploadId, dimensions: Dimensions) => Effect.Effect<void, InfraError>;
  readonly fail: (id: UploadId, reason: string) => Effect.Effect<void, InfraError>;
  readonly restart: (id: UploadId) => Effect.Effect<Job, JobNotFound | JobNotFailed | InfraError>;
  readonly claimStale: (cutoff: number) => Effect.Effect<ReadonlyArray<Upload>, InfraError>;
}

export class JobStore extends Context.Service<JobStore, JobStoreShape>()("effectlab/JobStore") {}
