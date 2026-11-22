import * as Schema from "effect/Schema";
import type { Subscription, SubscriptionId } from "./Subscription.ts";

export const EventId = Schema.String.check(Schema.isPattern(/^[\x21-\x7e]{1,256}$/)).pipe(
  Schema.brand("EventId"),
);
export type EventId = typeof EventId.Type;

interface Target {
  readonly subscriptionId: SubscriptionId;
  readonly url: string;
  readonly attempts: number;
}

export interface PendingDelivery extends Target {
  readonly status: "pending";
  readonly nextAttemptAt: number;
  readonly lastError?: string;
}

export interface DeliveredDelivery extends Target {
  readonly status: "delivered";
  readonly deliveredAt: number;
}

export interface FailedDelivery extends Target {
  readonly status: "failed";
  readonly lastError: string;
}

export type Delivery = PendingDelivery | DeliveredDelivery | FailedDelivery;

export interface InboundEvent {
  readonly id: EventId;
  readonly payload: unknown;
  readonly receivedAt: number;
}

export interface WebhookEvent extends InboundEvent {
  readonly deliveries: ReadonlyArray<Delivery>;
}

export interface StoredEvent extends WebhookEvent {
  readonly round: number;
  readonly targets: ReadonlyArray<Subscription>;
}

export const toView = ({ id, payload, receivedAt, deliveries }: StoredEvent): WebhookEvent => ({
  id,
  payload,
  receivedAt,
  deliveries,
});
