import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Random from "effect/Random";
import * as Ref from "effect/Ref";
import * as TestClock from "effect/testing/TestClock";
import { InfraError } from "../../src/InfraError.ts";
import { JobStore } from "../../src/uploads/JobStore.ts";
import { type Upload, UploadId } from "../../src/uploads/Upload.ts";
import {
  backoffSeconds,
  handleDeadLetter,
  handleJob,
  type JobMessage,
  MAX_RETRIES,
  STALE_AFTER_MILLIS,
  sweepStaleJobs,
} from "../../src/uploads/UploadJobs.ts";
import { UploadQueue } from "../../src/uploads/UploadQueue.ts";
import { UploadNotFound, UploadStore } from "../../src/uploads/UploadStore.ts";
import { fixture } from "../fixtures.ts";
import { sqliteJobStore } from "../sqlite.ts";

const upload: Upload = {
  id: UploadId.make("00000000-0000-4000-8000-000000000000"),
  contentType: "image/png",
  size: 94,
};

const infraDown = (operation: string) =>
  Effect.fail(new InfraError({ operation, cause: new Error("down") }));

type Call = "ack" | { readonly retryAfter: number };

const fakeMessage = (body: unknown, attempts = 1) => {
  const calls: Array<Call> = [];
  const message: JobMessage = {
    body,
    attempts,
    ack: () => void calls.push("ack"),
    retry: ({ delaySeconds }) => void calls.push({ retryAfter: delaySeconds }),
  };
  return { message, calls };
};

interface Options {
  readonly storage?: Uint8Array | "down" | "missing";
}

interface Recorded {
  readonly enqueued: Ref.Ref<ReadonlyArray<Upload>>;
}

const withServices = <A, E, R>(
  { storage = fixture("5x3.png") }: Options,
  test: (recorded: Recorded) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const enqueued = yield* Ref.make<ReadonlyArray<Upload>>([]);
    const services = Layer.mergeAll(
      sqliteJobStore,
      Layer.succeed(
        UploadStore,
        UploadStore.of({
          put: () => Effect.void,
          get: (id) =>
            storage === "down"
              ? infraDown("get")
              : storage === "missing"
                ? Effect.fail(new UploadNotFound({ id }))
                : Effect.succeed(storage),
        }),
      ),
      Layer.succeed(
        UploadQueue,
        UploadQueue.of({ enqueue: (job) => Ref.update(enqueued, (all) => [...all, job]) }),
      ),
    );
    return yield* test({ enqueued }).pipe(Effect.provide(services));
  });

const jobStatus = Effect.gen(function* () {
  return yield* (yield* JobStore).get(upload.id);
});

describe("backoffSeconds", () => {
  it("doubles the ceiling per attempt with jitter in its upper half", () => {
    expect([backoffSeconds(1, 0), backoffSeconds(1, 1)]).toEqual([3, 5]);
    expect([backoffSeconds(3, 0), backoffSeconds(3, 1)]).toEqual([10, 20]);
  });

  it("caps the delay at five minutes", () => {
    expect([backoffSeconds(12, 0), backoffSeconds(12, 1)]).toEqual([150, 300]);
  });

  it("finishes every retry well before the sweep treats a job as stale", () => {
    const attempts = Array.from({ length: MAX_RETRIES }, (_, i) => i + 1);
    const worstCaseSeconds = attempts.reduce((sum, n) => sum + backoffSeconds(n, 1), 0);
    expect(worstCaseSeconds * 1000).toBeLessThan(STALE_AFTER_MILLIS / 2);
  });
});

describe("handleJob", () => {
  it.effect("completes the job with the image dimensions and acks", () =>
    withServices({}, () =>
      Effect.gen(function* () {
        yield* (yield* JobStore).create(upload);
        const { message, calls } = fakeMessage(upload);
        yield* handleJob(message);
        expect(calls).toEqual(["ack"]);
        expect(yield* jobStatus).toEqual({ ...upload, status: "done", width: 5, height: 3 });
      }),
    ),
  );

  it.effect("retries with backoff when storage is down", () =>
    withServices({ storage: "down" }, () =>
      Effect.gen(function* () {
        const seeded = Random.withSeed("retry");
        yield* (yield* JobStore).create(upload);
        const { message, calls } = fakeMessage(upload, 3);
        yield* handleJob(message).pipe(seeded);
        const expected = backoffSeconds(3, yield* Random.next.pipe(seeded));
        expect(calls).toEqual([{ retryAfter: expected }]);
        expect((yield* jobStatus).status).toBe("received");
      }),
    ),
  );

  it.effect("fails the job and acks when the image can't be read", () =>
    withServices({ storage: new Uint8Array(8) }, () =>
      Effect.gen(function* () {
        yield* (yield* JobStore).create(upload);
        const { message, calls } = fakeMessage(upload);
        yield* handleJob(message);
        expect(calls).toEqual(["ack"]);
        expect(yield* jobStatus).toEqual({
          ...upload,
          status: "failed",
          error: "unreadable image header",
        });
      }),
    ),
  );

  it.effect("fails the job and acks when the stored image is missing", () =>
    withServices({ storage: "missing" }, () =>
      Effect.gen(function* () {
        yield* (yield* JobStore).create(upload);
        const { message, calls } = fakeMessage(upload);
        yield* handleJob(message);
        expect(calls).toEqual(["ack"]);
        expect(yield* jobStatus).toMatchObject({ status: "failed", error: "upload not found" });
      }),
    ),
  );

  it.effect("acks and discards a message whose body isn't an upload", () =>
    withServices({}, () =>
      Effect.gen(function* () {
        const { message, calls } = fakeMessage({ nonsense: true });
        yield* handleJob(message);
        expect(calls).toEqual(["ack"]);
      }),
    ),
  );
});

describe("handleDeadLetter", () => {
  it.effect("fails the job once retries are exhausted", () =>
    withServices({}, () =>
      Effect.gen(function* () {
        yield* (yield* JobStore).create(upload);
        const { message, calls } = fakeMessage(upload);
        yield* handleDeadLetter(message);
        expect(calls).toEqual(["ack"]);
        expect(yield* jobStatus).toMatchObject({ status: "failed", error: "retries exhausted" });
      }),
    ),
  );

  it.effect("leaves a job that already finished as done", () =>
    withServices({}, () =>
      Effect.gen(function* () {
        const jobs = yield* JobStore;
        yield* jobs.create(upload);
        yield* jobs.complete(upload.id, { width: 5, height: 3 });
        yield* handleDeadLetter(fakeMessage(upload).message);
        expect((yield* jobStatus).status).toBe("done");
      }),
    ),
  );
});

describe("sweepStaleJobs", () => {
  it.effect("re-enqueues jobs stuck in received, once per stale period", () =>
    withServices({}, ({ enqueued }) =>
      Effect.gen(function* () {
        yield* (yield* JobStore).create(upload);
        yield* sweepStaleJobs();
        expect(yield* Ref.get(enqueued)).toEqual([]);

        yield* TestClock.adjust(STALE_AFTER_MILLIS + 1);
        yield* sweepStaleJobs();
        yield* sweepStaleJobs();
        expect(yield* Ref.get(enqueued)).toEqual([upload]);
      }),
    ),
  );
});
