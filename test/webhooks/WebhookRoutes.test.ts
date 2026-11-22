import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as EventStore from "../../src/webhooks/EventStore.ts";
import * as Signature from "../../src/webhooks/Signature.ts";
import * as WebhookRoutes from "../../src/webhooks/WebhookRoutes.ts";
import { client, json } from "../http.ts";
import { sqliteSubscriptionStore } from "../sqlite.ts";

const secret = Signature.generateSecret();

const services = Layer.mergeAll(
  EventStore.layerMemory,
  sqliteSubscriptionStore,
  Layer.succeed(WebhookRoutes.WebhookSecret, Redacted.make(secret)),
);

const { call, postJson } = client(HttpRouter.toHttpEffect(WebhookRoutes.routes));

const deliver = (id: string, body: string, signingSecret = secret) =>
  Effect.gen(function* () {
    const signature = yield* Signature.sign(signingSecret, { id, timestamp: 0, body });
    return yield* call("/webhooks", {
      method: "POST",
      headers: { "webhook-id": id, "webhook-timestamp": "0", "webhook-signature": signature },
      body,
    });
  });

const subscribe = (url: string) =>
  postJson("/subscriptions", { url }).pipe(
    Effect.flatMap(json),
    Effect.map((body) => body as { id: string; secret: string }),
  );

describe("POST /webhooks", () => {
  it.effect("accepts a signed event once and acknowledges duplicates", () =>
    Effect.gen(function* () {
      const { id: subscriptionId } = yield* subscribe("https://subscriber.test/hook");
      const first = yield* deliver("evt_1", '{"n":1}');
      const second = yield* deliver("evt_1", '{"n":1}');
      expect([first.status, second.status]).toEqual([202, 200]);
      expect(yield* json(second)).toEqual({ id: "evt_1", status: "duplicate" });

      const event = yield* call("/events/evt_1").pipe(Effect.flatMap(json));
      expect(event).toMatchObject({
        id: "evt_1",
        payload: { n: 1 },
        deliveries: [{ subscriptionId, status: "pending", attempts: 0 }],
      });
    }).pipe(Effect.provide(services)),
  );

  it.effect("rejects a bad signature with 401", () =>
    Effect.gen(function* () {
      const response = yield* deliver("evt_1", "{}", Signature.generateSecret());
      expect(response.status).toBe(401);
      expect((yield* call("/events/evt_1")).status).toBe(404);
    }).pipe(Effect.provide(services)),
  );

  it.effect("rejects missing signature headers and non-JSON bodies with 400", () =>
    Effect.gen(function* () {
      const unsigned = yield* call("/webhooks", { method: "POST", body: "{}" });
      const notJson = yield* deliver("evt_1", "not json");
      expect([unsigned.status, notJson.status]).toEqual([400, 400]);
    }).pipe(Effect.provide(services)),
  );
});

describe("/events", () => {
  it.effect("replays an event to the current subscribers", () =>
    Effect.gen(function* () {
      yield* deliver("evt_1", "{}");
      const { id: subscriptionId } = yield* subscribe("https://late.test/hook");
      const response = yield* call("/events/evt_1/replay", { method: "POST" });
      expect(response.status).toBe(202);
      expect(yield* json(response)).toMatchObject({
        deliveries: [{ subscriptionId, status: "pending", attempts: 0 }],
      });
    }).pipe(Effect.provide(services)),
  );

  it.effect("returns 404 for unknown events", () =>
    Effect.gen(function* () {
      const statuses = yield* Effect.forEach(
        [call("/events/nope"), call("/events/nope/replay", { method: "POST" })],
        (request) => request.pipe(Effect.map((r) => r.status)),
      );
      expect(statuses).toEqual([404, 404]);
    }).pipe(Effect.provide(services)),
  );
});

describe("/subscriptions", () => {
  it.effect("returns the secret only on creation", () =>
    Effect.gen(function* () {
      const created = yield* subscribe("https://subscriber.test/hook");
      expect(created.secret).toMatch(/^whsec_/);
      const listed = yield* call("/subscriptions").pipe(Effect.flatMap(json));
      expect(listed).toEqual([
        { id: created.id, url: "https://subscriber.test/hook", createdAt: 0 },
      ]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("rejects URLs that aren't http(s)", () =>
    Effect.gen(function* () {
      expect((yield* postJson("/subscriptions", { url: "ftp://x.test" })).status).toBe(400);
    }).pipe(Effect.provide(services)),
  );

  it.effect("deletes a subscription once and 404s afterwards or for malformed ids", () =>
    Effect.gen(function* () {
      const { id } = yield* subscribe("https://subscriber.test/hook");
      const statuses = yield* Effect.forEach(
        [`/subscriptions/${id}`, `/subscriptions/${id}`, "/subscriptions/nope"],
        (path) => call(path, { method: "DELETE" }).pipe(Effect.map((r) => r.status)),
      );
      expect(statuses).toEqual([204, 404, 404]);
    }).pipe(Effect.provide(services)),
  );
});
