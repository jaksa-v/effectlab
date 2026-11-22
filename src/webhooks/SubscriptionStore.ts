import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { InfraError } from "../InfraError.ts";
import { type Subscription, SubscriptionId } from "./Subscription.ts";

export class SubscriptionNotFound extends Schema.TaggedError<SubscriptionNotFound>()(
  "SubscriptionNotFound",
  { id: SubscriptionId },
) {}

export interface SubscriptionStoreShape {
  readonly create: (subscription: Subscription) => Effect.Effect<void, InfraError>;
  readonly list: Effect.Effect<ReadonlyArray<Subscription>, InfraError>;
  readonly remove: (id: SubscriptionId) => Effect.Effect<void, SubscriptionNotFound | InfraError>;
}

export class SubscriptionStore extends Context.Service<SubscriptionStore, SubscriptionStoreShape>()(
  "effectlab/SubscriptionStore",
) {}
