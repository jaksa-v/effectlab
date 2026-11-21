import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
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

export const toUpload = ({ id, contentType, size }: Job): Upload => ({ id, contentType, size });

export class JobStore extends Context.Service<JobStore, JobStoreShape>()("effectlab/JobStore") {
  static readonly layerMemory = Layer.effect(
    JobStore,
    Effect.gen(function* () {
      const entries = yield* Ref.make<ReadonlyMap<UploadId, { job: Job; updatedAt: number }>>(
        new Map(),
      );
      const save = (job: Job) =>
        Effect.flatMap(Clock.currentTimeMillis, (updatedAt) =>
          Ref.update(entries, (map) => new Map(map).set(job.id, { job, updatedAt })),
        );
      const find = (id: UploadId) => Effect.map(Ref.get(entries), (map) => map.get(id)?.job);

      const create = (upload: Upload) => {
        const job: Job = { ...upload, status: "received" };
        return Effect.as(save(job), job);
      };

      const get = Effect.fn("JobStore.get")(function* (id: UploadId) {
        const job = yield* find(id);
        if (job === undefined) return yield* new JobNotFound({ id });
        return job;
      });

      const complete = Effect.fn("JobStore.complete")(function* (
        id: UploadId,
        { width, height }: Dimensions,
      ) {
        const job = yield* find(id);
        if (job !== undefined) yield* save({ ...toUpload(job), status: "done", width, height });
      });

      const fail = Effect.fn("JobStore.fail")(function* (id: UploadId, error: string) {
        const job = yield* find(id);
        if (job !== undefined && job.status !== "done") {
          yield* save({ ...toUpload(job), status: "failed", error });
        }
      });

      const restart = Effect.fn("JobStore.restart")(function* (id: UploadId) {
        const job = yield* get(id);
        if (job.status !== "failed") return yield* new JobNotFailed({ id });
        return yield* create(toUpload(job));
      });

      const claimStale = Effect.fn("JobStore.claimStale")(function* (cutoff: number) {
        const stale = Array.from((yield* Ref.get(entries)).values())
          .filter(({ job, updatedAt }) => job.status === "received" && updatedAt < cutoff)
          .map(({ job }) => job);
        yield* Effect.forEach(stale, save, { discard: true });
        return stale.map(toUpload);
      });

      return JobStore.of({ create, get, complete, fail, restart, claimStale });
    }),
  );
}
