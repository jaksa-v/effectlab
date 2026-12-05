import * as ByteSize from "effect/ByteSize";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { authorized } from "../Auth.ts";
import { errorResponse } from "../Http.ts";
import { Url } from "../Url.ts";
import { EventId } from "./Event.ts";
import { EventStore } from "./EventStore.ts";
import * as Signature from "./Signature.ts";
import { SubscriptionId } from "./Subscription.ts";
import { SubscriptionStore } from "./SubscriptionStore.ts";

export class WebhookSecret extends Context.Service<WebhookSecret, Redacted.Redacted<string>>()(
  "effectlab/WebhookSecret",
) {}

const MAX_PAYLOAD_SIZE = ByteSize.kibibytes(64);

const WebhookHeaders = Schema.Struct({
  "webhook-id": EventId,
  "webhook-timestamp": Schema.NumberFromString.check(Schema.isInt()),
  "webhook-signature": Schema.String,
});
const Payload = Schema.fromJsonString(Schema.Unknown);
const CreateSubscription = Schema.Struct({ url: Url });
const EventParams = Schema.Struct({ id: EventId });
const SubscriptionParams = Schema.Struct({ id: SubscriptionId });

const notFound = () => Effect.succeed(errorResponse(404, "NotFound"));

const receive = Effect.fn("WebhookRoutes.receive")(
  function* (request: HttpServerRequest.HttpServerRequest) {
    const events = yield* EventStore;
    const subscriptions = yield* SubscriptionStore;
    const headers = yield* HttpServerRequest.schemaHeaders(WebhookHeaders);
    const id = headers["webhook-id"];
    const body = yield* request.text.pipe(
      Effect.provideService(HttpServerRequest.MaxBodySize, MAX_PAYLOAD_SIZE),
    );
    yield* Signature.verify(
      Redacted.value(yield* WebhookSecret),
      { id, timestamp: headers["webhook-timestamp"], body },
      headers["webhook-signature"],
    );
    const payload = yield* Schema.decodeEffect(Payload)(body);
    const receivedAt = yield* Clock.currentTimeMillis;
    const outcome = yield* events.receive({ id, payload, receivedAt }, yield* subscriptions.list);
    return HttpServerResponse.jsonUnsafe(
      { id, status: outcome },
      { status: outcome === "accepted" ? 202 : 200 },
    );
  },
  Effect.catchTag("InvalidSignature", (e) =>
    Effect.succeed(errorResponse(401, "InvalidSignature", e.reason)),
  ),
);

const getEvent = Effect.fn("WebhookRoutes.getEvent")(
  function* () {
    const events = yield* EventStore;
    const { id } = yield* HttpRouter.schemaPathParams(EventParams);
    return HttpServerResponse.jsonUnsafe(yield* events.get(id));
  },
  Effect.catchTags({ SchemaError: notFound, EventNotFound: notFound }),
);

const replayEvent = Effect.fn("WebhookRoutes.replayEvent")(
  function* () {
    const events = yield* EventStore;
    const subscriptions = yield* SubscriptionStore;
    const { id } = yield* HttpRouter.schemaPathParams(EventParams);
    const event = yield* events.replay(id, yield* subscriptions.list);
    return HttpServerResponse.jsonUnsafe(event, { status: 202 });
  },
  Effect.catchTags({ SchemaError: notFound, EventNotFound: notFound }),
);

const createSubscription = Effect.fn("WebhookRoutes.createSubscription")(function* () {
  const subscriptions = yield* SubscriptionStore;
  const { url } = yield* HttpServerRequest.schemaBodyJson(CreateSubscription);
  const subscription = {
    id: SubscriptionId.make(crypto.randomUUID()),
    url,
    secret: Signature.generateSecret(),
    createdAt: yield* Clock.currentTimeMillis,
  };
  yield* subscriptions.create(subscription);
  return HttpServerResponse.jsonUnsafe(subscription, { status: 201 });
});

const listSubscriptions = Effect.fn("WebhookRoutes.listSubscriptions")(function* () {
  const subscriptions = yield* SubscriptionStore;
  const all = yield* subscriptions.list;
  return HttpServerResponse.jsonUnsafe(
    all.map(({ id, url, createdAt }) => ({ id, url, createdAt })),
  );
});

const deleteSubscription = Effect.fn("WebhookRoutes.deleteSubscription")(
  function* () {
    const subscriptions = yield* SubscriptionStore;
    const { id } = yield* HttpRouter.schemaPathParams(SubscriptionParams);
    yield* subscriptions.remove(id);
    return HttpServerResponse.empty({ status: 204 });
  },
  Effect.catchTags({ SchemaError: notFound, SubscriptionNotFound: notFound }),
);

export const routes = HttpRouter.addAll([
  // Public: senders authenticate with the webhook signature instead of the API token.
  HttpRouter.route("POST", "/webhooks", receive),
  HttpRouter.route("GET", "/events/:id", authorized(getEvent)),
  HttpRouter.route("POST", "/events/:id/replay", authorized(replayEvent)),
  HttpRouter.route("POST", "/subscriptions", authorized(createSubscription)),
  HttpRouter.route("GET", "/subscriptions", authorized(listSubscriptions)),
  HttpRouter.route("DELETE", "/subscriptions/:id", authorized(deleteSubscription)),
]);
