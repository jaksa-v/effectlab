import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Random from "effect/Random";
import * as TestClock from "effect/testing/TestClock";
import { backoffSeconds } from "../../src/Backoff.ts";
import { EventId, type StoredEvent } from "../../src/webhooks/Event.ts";
import * as Signature from "../../src/webhooks/Signature.ts";
import { type Subscription, SubscriptionId } from "../../src/webhooks/Subscription.ts";
import {
  deliverDue,
  EventStorage,
  MAX_ATTEMPTS,
  receive,
  replay,
} from "../../src/webhooks/WebhookEvents.ts";

const subscriber = (n: number): Subscription => ({
  id: SubscriptionId.make(`00000000-0000-4000-8000-00000000000${n}`),
  url: `https://subscriber-${n}.test/hook`,
  secret: Signature.generateSecret(),
  createdAt: 0,
});

const alice = subscriber(1);
const bob = subscriber(2);
const event = { id: EventId.make("evt_1"), payload: { hello: "world" }, receivedAt: 0 };

interface Sent {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

const harness = (respond: (url: string) => number | Effect.Effect<number>) => {
  const state: { event: StoredEvent | undefined; wakes: Array<number>; sent: Array<Sent> } = {
    event: undefined,
    wakes: [],
    sent: [],
  };
  const storage = EventStorage.of({
    load: Effect.sync(() => state.event),
    save: (stored) => Effect.sync(() => void (state.event = stored)),
    wakeAt: (time) => Effect.sync(() => void state.wakes.push(time)),
  });
  const client = HttpClient.make((request) => {
    const body = request.body._tag === "Uint8Array" ? (request.body.text ?? "") : "";
    state.sent.push({ url: request.url, headers: request.headers, body });
    const status = respond(request.url);
    return (Effect.isEffect(status) ? status : Effect.succeed(status)).pipe(
      Effect.map((code) =>
        HttpClientResponse.fromWeb(request, new Response(null, { status: code })),
      ),
    );
  });
  const run = <A, E>(effect: Effect.Effect<A, E, EventStorage | HttpClient.HttpClient>) =>
    effect.pipe(
      Effect.provideService(EventStorage, storage),
      Effect.provideService(HttpClient.HttpClient, client),
    );
  const deliveries = () => state.event?.deliveries ?? [];
  return { state, storage, run, deliveries };
};

describe("receive", () => {
  it.effect("stores the event once and schedules a delivery per subscriber", () =>
    Effect.gen(function* () {
      const { state, run, deliveries } = harness(() => 200);
      expect(yield* run(receive(event, [alice, bob]))).toBe("accepted");
      expect(yield* run(receive({ ...event, payload: "changed" }, [alice]))).toBe("duplicate");
      expect(state.event?.payload).toEqual(event.payload);
      expect(deliveries().map((d) => [d.subscriptionId, d.status])).toEqual([
        [alice.id, "pending"],
        [bob.id, "pending"],
      ]);
      expect(state.wakes).toEqual([0]);
    }),
  );
});

describe("deliverDue", () => {
  it.effect("posts the payload signed with each subscriber's secret", () =>
    Effect.gen(function* () {
      const { state, run, deliveries } = harness(() => 204);
      yield* run(receive(event, [alice, bob]));
      yield* run(deliverDue());

      expect(state.sent.map((s) => s.url)).toEqual([alice.url, bob.url]);
      for (const [sent, target] of [
        [state.sent[0], alice],
        [state.sent[1], bob],
      ] as const) {
        expect(sent?.body).toBe(JSON.stringify(event.payload));
        expect(sent?.headers["webhook-id"]).toBe(event.id);
        yield* Signature.verify(
          target.secret,
          {
            id: event.id,
            timestamp: Number(sent?.headers["webhook-timestamp"]),
            body: sent?.body ?? "",
          },
          sent?.headers["webhook-signature"] ?? "",
        );
      }
      expect(deliveries().map((d) => [d.status, d.attempts])).toEqual([
        ["delivered", 1],
        ["delivered", 1],
      ]);
      expect(state.wakes).toEqual([0]);
    }),
  );

  it.effect("retries a failing subscriber with backoff without resending to the others", () =>
    Effect.gen(function* () {
      const { state, run, deliveries } = harness((url) => (url === bob.url ? 503 : 200));
      const seeded = Random.withSeed("delivery");
      yield* run(receive(event, [alice, bob]));
      yield* run(deliverDue()).pipe(seeded);

      const retryAt = backoffSeconds(1, yield* Random.next.pipe(seeded)) * 1000;
      expect(deliveries()[1]).toMatchObject({
        status: "pending",
        attempts: 1,
        nextAttemptAt: retryAt,
      });
      expect(state.wakes).toEqual([0, retryAt]);

      yield* run(deliverDue());
      expect(state.sent).toHaveLength(2);

      yield* TestClock.setTime(retryAt);
      yield* run(deliverDue());
      expect(state.sent.map((s) => s.url)).toEqual([alice.url, bob.url, bob.url]);
    }),
  );

  it.effect("gives up after the last attempt and records the error", () =>
    Effect.gen(function* () {
      const { state, run, deliveries } = harness(() => 500);
      yield* run(receive(event, [alice]));
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        yield* run(deliverDue());
        yield* TestClock.adjust("10 minutes");
      }
      yield* run(deliverDue());

      expect(state.sent).toHaveLength(MAX_ATTEMPTS);
      expect(deliveries()[0]).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
      expect(deliveries()[0]).toHaveProperty("lastError", expect.stringContaining("500"));
    }),
  );
});

describe("replay", () => {
  it.effect("starts a fresh round for the current subscribers", () =>
    Effect.gen(function* () {
      const { run, deliveries } = harness(() => 200);
      yield* run(receive(event, [alice]));
      yield* run(deliverDue());
      yield* TestClock.setTime(5000);
      yield* run(replay([alice, bob]));

      expect(deliveries()).toEqual([
        {
          subscriptionId: alice.id,
          url: alice.url,
          status: "pending",
          attempts: 0,
          nextAttemptAt: 5000,
        },
        {
          subscriptionId: bob.id,
          url: bob.url,
          status: "pending",
          attempts: 0,
          nextAttemptAt: 5000,
        },
      ]);
    }),
  );

  it.effect("discards results of attempts that were in flight when the replay began", () =>
    Effect.gen(function* () {
      let replayDuringDelivery: Effect.Effect<number> = Effect.succeed(200);
      const { storage, run, deliveries } = harness(() => replayDuringDelivery);
      replayDuringDelivery = replay([alice]).pipe(
        Effect.provideService(EventStorage, storage),
        Effect.as(500),
      );
      yield* run(receive(event, [alice]));
      yield* run(deliverDue());

      expect(deliveries()).toEqual([
        {
          subscriptionId: alice.id,
          url: alice.url,
          status: "pending",
          attempts: 0,
          nextAttemptAt: 0,
        },
      ]);
    }),
  );

  it.effect("reports a missing event", () =>
    Effect.gen(function* () {
      const { run } = harness(() => 200);
      expect(yield* run(replay([alice]))).toBeUndefined();
    }),
  );
});
