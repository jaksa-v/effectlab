import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Random from "effect/Random";
import { InfraError } from "../../src/InfraError.ts";
import { type Upload, UploadId } from "../../src/uploads/Upload.ts";
import {
  backoffSeconds,
  DeadLetters,
  handleJob,
  type JobMessage,
} from "../../src/uploads/UploadJobs.ts";
import { UploadStore } from "../../src/uploads/UploadStore.ts";
import { fixture } from "../fixtures.ts";

const upload: Upload = {
  id: UploadId.make("00000000-0000-4000-8000-000000000000"),
  contentType: "image/png",
  size: 94,
};

const png = fixture("5x3.png");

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

const run = (
  message: JobMessage,
  options: { readonly storage: Uint8Array | "down"; readonly deadLetters: "ok" | "down" },
) => {
  const deadLettered: Array<unknown> = [];
  const services = Layer.mergeAll(
    Layer.succeed(
      UploadStore,
      UploadStore.of({
        put: () => Effect.void,
        get: () =>
          options.storage === "down" ? infraDown("get") : Effect.succeed(options.storage),
      }),
    ),
    Layer.succeed(
      DeadLetters,
      DeadLetters.of({
        send: (body) =>
          options.deadLetters === "ok"
            ? Effect.sync(() => void deadLettered.push(body))
            : infraDown("dead-letter"),
      }),
    ),
  );
  return handleJob(message).pipe(Effect.provide(services), Effect.as(deadLettered));
};

describe("backoffSeconds", () => {
  it("doubles the ceiling per attempt with jitter in its upper half", () => {
    expect([backoffSeconds(1, 0), backoffSeconds(1, 1)]).toEqual([3, 5]);
    expect([backoffSeconds(3, 0), backoffSeconds(3, 1)]).toEqual([10, 20]);
  });

  it("caps the delay at five minutes", () => {
    expect([backoffSeconds(12, 0), backoffSeconds(12, 1)]).toEqual([150, 300]);
  });
});

describe("handleJob", () => {
  it.effect("acks a processed upload", () =>
    Effect.gen(function* () {
      const { message, calls } = fakeMessage(upload);
      const deadLettered = yield* run(message, { storage: png, deadLetters: "ok" });
      expect(calls).toEqual(["ack"]);
      expect(deadLettered).toEqual([]);
    }),
  );

  it.effect("retries with backoff when storage is down", () =>
    Effect.gen(function* () {
      const seeded = Random.withSeed("retry");
      const { message, calls } = fakeMessage(upload, 3);
      const deadLettered = yield* run(message, { storage: "down", deadLetters: "ok" }).pipe(seeded);
      const expected = backoffSeconds(3, yield* Random.next.pipe(seeded));
      expect(calls).toEqual([{ retryAfter: expected }]);
      expect(deadLettered).toEqual([]);
    }),
  );

  it.effect("dead-letters a message whose body isn't an upload", () =>
    Effect.gen(function* () {
      const { message, calls } = fakeMessage({ nonsense: true });
      const deadLettered = yield* run(message, { storage: png, deadLetters: "ok" });
      expect(calls).toEqual(["ack"]);
      expect(deadLettered).toEqual([{ nonsense: true }]);
    }),
  );

  it.effect("dead-letters an upload whose image can't be read", () =>
    Effect.gen(function* () {
      const { message, calls } = fakeMessage(upload);
      const deadLettered = yield* run(message, { storage: new Uint8Array(8), deadLetters: "ok" });
      expect(calls).toEqual(["ack"]);
      expect(deadLettered).toEqual([upload]);
    }),
  );

  it.effect("retries instead of acking when dead-lettering fails", () =>
    Effect.gen(function* () {
      const { message, calls } = fakeMessage({ nonsense: true });
      yield* run(message, { storage: png, deadLetters: "down" });
      expect(calls).toEqual([{ retryAfter: expect.any(Number) }]);
    }),
  );
});
