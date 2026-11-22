import * as Schema from "effect/Schema";
import { Url } from "../Url.ts";

export const SubscriptionId = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("SubscriptionId"),
);
export type SubscriptionId = typeof SubscriptionId.Type;

export const Subscription = Schema.Struct({
  id: SubscriptionId,
  url: Url,
  secret: Schema.String,
  createdAt: Schema.Int,
});
export interface Subscription extends Schema.Schema.Type<typeof Subscription> {}
