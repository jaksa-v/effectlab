import * as Cloudflare from "@alchemy.run/cloudflare";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import { infraError } from "../InfraError.ts";
import { type EventId, type InboundEvent, type StoredEvent, toView } from "./Event.ts";
import { EventNotFound, EventStore } from "./EventStore.ts";
import type { Subscription } from "./Subscription.ts";
import { deliverDue, EventStorage, receive, replay } from "./WebhookEvents.ts";

export class EventObject extends Cloudflare.DurableObject<EventObject>()(
  "EventObject",
  Effect.map(Cloudflare.DurableObjectState, (state) =>
    Effect.sync(() => {
      const kv = state.storage.kv;
      const load = Effect.sync(() => kv.get<StoredEvent>("event"));
      const run = <A, E>(effect: Effect.Effect<A, E, EventStorage | HttpClient.HttpClient>) =>
        Effect.gen(function* () {
          const withRuntime = Effect.provideService(RuntimeContext, yield* RuntimeContext);
          const storage = EventStorage.of({
            load,
            save: (event) => Effect.sync(() => kv.put("event", event)),
            wakeAt: (time) => state.storage.setAlarm(time).pipe(withRuntime),
          });
          return yield* effect.pipe(
            Effect.provideService(EventStorage, storage),
            Effect.provide(FetchHttpClient.layer),
          );
        });

      return {
        receive: (event: InboundEvent, targets: ReadonlyArray<Subscription>) =>
          run(receive(event, targets)),
        get: () => load,
        replay: (targets: ReadonlyArray<Subscription>) => run(replay(targets)),
        alarm: () => run(deliverDue()),
      };
    }),
  ),
) {}

export const layer = (events: Cloudflare.DurableObject<EventObject>) =>
  Layer.effect(
    EventStore,
    Effect.gen(function* () {
      const withRuntime = Effect.provideService(RuntimeContext, yield* RuntimeContext);

      const receiveEvent = Effect.fn("EventStore.receive")(function* (
        event: InboundEvent,
        targets: ReadonlyArray<Subscription>,
      ) {
        return yield* events
          .getByName(event.id)
          .receive(event, targets)
          .pipe(withRuntime, infraError("EventStore.receive"));
      });

      const get = Effect.fn("EventStore.get")(function* (id: EventId) {
        const event = yield* events
          .getByName(id)
          .get()
          .pipe(withRuntime, infraError("EventStore.get"));
        if (event === undefined) return yield* new EventNotFound({ id });
        return toView(event);
      });

      const replayEvent = Effect.fn("EventStore.replay")(function* (
        id: EventId,
        targets: ReadonlyArray<Subscription>,
      ) {
        const event = yield* events
          .getByName(id)
          .replay(targets)
          .pipe(withRuntime, infraError("EventStore.replay"));
        if (event === undefined) return yield* new EventNotFound({ id });
        return toView(event);
      });

      return EventStore.of({ receive: receiveEvent, get, replay: replayEvent });
    }),
  );
