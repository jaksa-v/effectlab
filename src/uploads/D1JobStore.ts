import * as Cloudflare from "@alchemy.run/cloudflare";
import * as SQL from "@alchemy.run/cloudflare/D1/SQL";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import { camelToSnake, snakeToCamel } from "effect/String";
import { infraError } from "../InfraError.ts";
import type { Dimensions } from "./ImageHeader.ts";
import { JobNotFailed, JobNotFound, JobStore } from "./JobStore.ts";
import { Job, Upload, type UploadId } from "./Upload.ts";

export const Database = Cloudflare.D1.Database("Jobs", { migrations: "./migrations" });

const decodeJobs = Schema.decodeUnknownEffect(Schema.Array(Job));
const decodeUploads = Schema.decodeUnknownEffect(Schema.Array(Upload));

export const sqlConfig = { transformQueryNames: camelToSnake, transformResultNames: snakeToCamel };

export const layer = Effect.fn(function* (database: Cloudflare.D1.QueryDatabaseClient) {
  return Layer.succeed(JobStore, make(yield* SQL.D1(database, sqlConfig)));
});

export const make = (sql: SqlClient.SqlClient) => {
  const create = Effect.fn("JobStore.create")(function* (upload: Upload) {
    const job: Job = { ...upload, status: "received" };
    const updatedAt = yield* Clock.currentTimeMillis;
    yield* sql`INSERT INTO jobs ${sql.insert({ ...job, updatedAt })}`.pipe(
      infraError("JobStore.create"),
    );
    return job;
  });

  const get = Effect.fn("JobStore.get")(function* (id: UploadId) {
    const [job] = yield* sql`SELECT * FROM jobs WHERE id = ${id}`.pipe(
      Effect.flatMap(decodeJobs),
      infraError("JobStore.get"),
    );
    if (job === undefined) return yield* new JobNotFound({ id });
    return job;
  });

  const complete = Effect.fn("JobStore.complete")(function* (
    id: UploadId,
    { width, height }: Dimensions,
  ) {
    const now = yield* Clock.currentTimeMillis;
    yield* sql`UPDATE jobs SET status = 'done', width = ${width}, height = ${height},
      error = NULL, updated_at = ${now} WHERE id = ${id}`.pipe(infraError("JobStore.complete"));
  });

  const fail = Effect.fn("JobStore.fail")(function* (id: UploadId, reason: string) {
    const now = yield* Clock.currentTimeMillis;
    yield* sql`UPDATE jobs SET status = 'failed', error = ${reason}, updated_at = ${now}
      WHERE id = ${id} AND status <> 'done'`.pipe(infraError("JobStore.fail"));
  });

  const restart = Effect.fn("JobStore.restart")(function* (id: UploadId) {
    const now = yield* Clock.currentTimeMillis;
    const [job] = yield* sql`UPDATE jobs SET status = 'received', error = NULL,
      updated_at = ${now} WHERE id = ${id} AND status = 'failed' RETURNING *`.pipe(
      Effect.flatMap(decodeJobs),
      infraError("JobStore.restart"),
    );
    if (job !== undefined) return job;
    yield* get(id);
    return yield* new JobNotFailed({ id });
  });

  const claimStale = Effect.fn("JobStore.claimStale")(function* (cutoff: number) {
    const now = yield* Clock.currentTimeMillis;
    return yield* sql`UPDATE jobs SET updated_at = ${now}
      WHERE status = 'received' AND updated_at < ${cutoff}
      RETURNING id, content_type, size`.pipe(
      Effect.flatMap(decodeUploads),
      infraError("JobStore.claimStale"),
    );
  });

  return JobStore.of({ create, get, complete, fail, restart, claimStale });
};
