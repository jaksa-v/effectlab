import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type { InfraError } from "../InfraError.ts";
import {
  EventId,
  type InboundEvent,
  type StoredEvent,
  toView,
  type WebhookEvent,
} from "./Event.ts";
import type { Subscription } from "./Subscription.ts";
import { EventStorage, receive, replay } from "./WebhookEvents.ts";

export class EventNotFound extends Schema.TaggedError<EventNotFound>()("EventNotFound", {
  id: EventId,
}) {}

export type ReceiveOutcome = "accepted" | "duplicate";

export interface EventStoreShape {
  readonly receive: (
    event: InboundEvent,
    targets: ReadonlyArray<Subscription>,
  ) => Effect.Effect<ReceiveOutcome, InfraError>;
  readonly get: (id: EventId) => Effect.Effect<WebhookEvent, EventNotFound | InfraError>;
  readonly replay: (
    id: EventId,
    targets: ReadonlyArray<Subscription>,
  ) => Effect.Effect<WebhookEvent, EventNotFound | InfraError>;
}

export class EventStore extends Context.Service<EventStore, EventStoreShape>()(
  "effectlab/EventStore",
) {}

export const layerMemory = Layer.sync(EventStore, () => {
  const events = new Map<EventId, StoredEvent>();
  const storage = (id: EventId) =>
    EventStorage.of({
      load: Effect.sync(() => events.get(id)),
      save: (event) => Effect.sync(() => void events.set(id, event)),
      wakeAt: () => Effect.void,
    });

  return EventStore.of({
    receive: (event, targets) =>
      receive(event, targets).pipe(Effect.provideService(EventStorage, storage(event.id))),
    get: (id) => {
      const event = events.get(id);
      return event === undefined
        ? Effect.fail(new EventNotFound({ id }))
        : Effect.succeed(toView(event));
    },
    replay: (id, targets) =>
      replay(targets).pipe(
        Effect.provideService(EventStorage, storage(id)),
        Effect.flatMap((event) =>
          event === undefined
            ? Effect.fail(new EventNotFound({ id }))
            : Effect.succeed(toView(event)),
        ),
      ),
  });
});
