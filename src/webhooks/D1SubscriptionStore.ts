import type * as Cloudflare from "@alchemy.run/cloudflare";
import * as SQL from "@alchemy.run/cloudflare/D1/SQL";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import { sqlConfig } from "../Database.ts";
import { infraError } from "../InfraError.ts";
import { Subscription, type SubscriptionId } from "./Subscription.ts";
import { SubscriptionNotFound, SubscriptionStore } from "./SubscriptionStore.ts";

const decodeSubscriptions = Schema.decodeUnknownEffect(Schema.Array(Subscription));

export const layer = Effect.fn(function* (database: Cloudflare.D1.QueryDatabaseClient) {
  return Layer.succeed(SubscriptionStore, make(yield* SQL.D1(database, sqlConfig)));
});

export const make = (sql: SqlClient.SqlClient) => {
  const create = Effect.fn("SubscriptionStore.create")(function* (subscription: Subscription) {
    yield* sql`INSERT INTO subscriptions ${sql.insert(subscription)}`.pipe(
      infraError("SubscriptionStore.create"),
    );
  });

  const list = sql`SELECT * FROM subscriptions ORDER BY created_at`.pipe(
    Effect.flatMap(decodeSubscriptions),
    infraError("SubscriptionStore.list"),
    Effect.withSpan("SubscriptionStore.list"),
  );

  const remove = Effect.fn("SubscriptionStore.remove")(function* (id: SubscriptionId) {
    const deleted = yield* sql`DELETE FROM subscriptions WHERE id = ${id} RETURNING id`.pipe(
      infraError("SubscriptionStore.remove"),
    );
    if (deleted.length === 0) return yield* new SubscriptionNotFound({ id });
  });

  return SubscriptionStore.of({ create, list, remove });
};
