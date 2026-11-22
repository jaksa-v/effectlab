import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Random from "effect/Random";
import { backoffSeconds } from "../Backoff.ts";
import type { Delivery, InboundEvent, PendingDelivery, StoredEvent } from "./Event.ts";
import * as Signature from "./Signature.ts";
import type { Subscription } from "./Subscription.ts";

export const MAX_ATTEMPTS = 8;
const REQUEST_TIMEOUT = Duration.seconds(10);
const CONCURRENCY = 10;

export interface EventStorageShape {
  readonly load: Effect.Effect<StoredEvent | undefined>;
  readonly save: (event: StoredEvent) => Effect.Effect<void>;
  readonly wakeAt: (time: number) => Effect.Effect<void>;
}

export class EventStorage extends Context.Service<EventStorage, EventStorageShape>()(
  "effectlab/EventStorage",
) {}

const startRound = (targets: ReadonlyArray<Subscription>, now: number) =>
  targets.map((target): Delivery => ({
    subscriptionId: target.id,
    url: target.url,
    status: "pending",
    attempts: 0,
    nextAttemptAt: now,
  }));

const scheduleNext = Effect.fn(function* (deliveries: ReadonlyArray<Delivery>) {
  const storage = yield* EventStorage;
  const due = deliveries.flatMap((d) => (d.status === "pending" ? [d.nextAttemptAt] : []));
  if (due.length > 0) yield* storage.wakeAt(Math.min(...due));
});

export const receive = Effect.fn("WebhookEvents.receive")(function* (
  event: InboundEvent,
  targets: ReadonlyArray<Subscription>,
) {
  const storage = yield* EventStorage;
  if ((yield* storage.load) !== undefined) return "duplicate" as const;
  const deliveries = startRound(targets, event.receivedAt);
  yield* storage.save({ ...event, round: 0, targets, deliveries });
  yield* scheduleNext(deliveries);
  return "accepted" as const;
});

export const replay = Effect.fn("WebhookEvents.replay")(function* (
  targets: ReadonlyArray<Subscription>,
) {
  const storage = yield* EventStorage;
  const event = yield* storage.load;
  if (event === undefined) return undefined;
  const now = yield* Clock.currentTimeMillis;
  const replayed = {
    ...event,
    round: event.round + 1,
    targets,
    deliveries: startRound(targets, now),
  };
  yield* storage.save(replayed);
  yield* scheduleNext(replayed.deliveries);
  return replayed;
});

const describe = (error: { readonly _tag: string; readonly message: string }) =>
  error._tag === "TimeoutError" ? "timed out" : error.message;

const attempt = Effect.fn("WebhookEvents.attempt")(function* (
  event: StoredEvent,
  delivery: PendingDelivery,
) {
  const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);
  const now = yield* Clock.currentTimeMillis;
  const { subscriptionId, url } = delivery;
  const attempts = delivery.attempts + 1;
  const target = event.targets.find((t) => t.id === subscriptionId);
  if (target === undefined) {
    return {
      subscriptionId,
      url,
      attempts,
      status: "failed",
      lastError: "subscription missing",
    } as const;
  }

  const body = JSON.stringify(event.payload);
  const timestamp = Math.floor(now / 1000);
  const signature = yield* Signature.sign(target.secret, { id: event.id, timestamp, body });
  const request = HttpClientRequest.post(url).pipe(
    HttpClientRequest.bodyText(body, "application/json"),
    HttpClientRequest.setHeaders({
      "webhook-id": event.id,
      "webhook-timestamp": String(timestamp),
      "webhook-signature": signature,
    }),
  );

  return yield* client.execute(request).pipe(
    Effect.timeout(REQUEST_TIMEOUT),
    Effect.as<Delivery>({ subscriptionId, url, attempts, status: "delivered", deliveredAt: now }),
    Effect.catch((error) =>
      Effect.gen(function* () {
        const lastError = describe(error);
        if (attempts >= MAX_ATTEMPTS) {
          yield* Effect.logError("webhook delivery failed", { id: event.id, url, lastError });
          return { subscriptionId, url, attempts, status: "failed", lastError } as const;
        }
        const nextAttemptAt = now + backoffSeconds(attempts, yield* Random.next) * 1000;
        yield* Effect.logWarning("webhook delivery attempt failed", {
          id: event.id,
          url,
          attempts,
          lastError,
        });
        return {
          subscriptionId,
          url,
          attempts,
          status: "pending",
          nextAttemptAt,
          lastError,
        } as const;
      }),
    ),
  );
});

export const deliverDue = Effect.fn("WebhookEvents.deliverDue")(function* () {
  const storage = yield* EventStorage;
  const event = yield* storage.load;
  if (event === undefined) return;
  const now = yield* Clock.currentTimeMillis;
  const due = event.deliveries.flatMap((d) =>
    d.status === "pending" && d.nextAttemptAt <= now ? [d] : [],
  );
  const attempted = yield* Effect.forEach(
    due,
    (delivery) => attempt(event, delivery).pipe(Effect.map((d) => [d.subscriptionId, d] as const)),
    { concurrency: CONCURRENCY },
  );

  const latest = yield* storage.load;
  if (latest === undefined || latest.round !== event.round) return;
  const results = new Map(attempted);
  const deliveries = latest.deliveries.map((d) => results.get(d.subscriptionId) ?? d);
  yield* storage.save({ ...latest, deliveries });
  yield* scheduleNext(deliveries);
});
