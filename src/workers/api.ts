import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import { ApiToken } from "../Auth.ts";
import { Database } from "../Database.ts";
import { handleErrors } from "../Http.ts";
import * as DurableLinkStore from "../links/DurableLinkStore.ts";
import * as LinkRoutes from "../links/LinkRoutes.ts";
import * as CloudflareUploadQueue from "../uploads/CloudflareUploadQueue.ts";
import * as D1JobStore from "../uploads/D1JobStore.ts";
import * as R2UploadStore from "../uploads/R2UploadStore.ts";
import * as UploadRoutes from "../uploads/UploadRoutes.ts";
import * as D1SubscriptionStore from "../webhooks/D1SubscriptionStore.ts";
import * as DurableEventStore from "../webhooks/DurableEventStore.ts";
import * as WebhookRoutes from "../webhooks/WebhookRoutes.ts";

export default Cloudflare.Worker(
  "Api",
  { main: import.meta.url },
  Effect.gen(function* () {
    const links = yield* DurableLinkStore.LinkObject;
    const events = yield* DurableEventStore.EventObject;
    const uploads = yield* Cloudflare.R2.ReadWriteBucket(R2UploadStore.Bucket);
    const jobQueue = yield* Cloudflare.Queues.WriteQueue(CloudflareUploadQueue.Queue);
    const database = yield* Cloudflare.D1.QueryDatabase(Database);
    const webhookSecret = yield* Config.Redacted("WEBHOOK_SECRET");
    const apiToken = yield* Config.Redacted("API_TOKEN");
    const services = Layer.mergeAll(
      DurableLinkStore.layer(links),
      DurableEventStore.layer(events),
      R2UploadStore.layer(uploads),
      CloudflareUploadQueue.layer(jobQueue),
      yield* D1JobStore.layer(database),
      yield* D1SubscriptionStore.layer(database),
      Layer.succeed(WebhookRoutes.WebhookSecret, webhookSecret),
      Layer.succeed(ApiToken, apiToken),
    );
    const routes = Layer.mergeAll(LinkRoutes.routes, UploadRoutes.routes, WebhookRoutes.routes);
    return {
      fetch: HttpRouter.toHttpEffect(routes).pipe(
        Effect.map((handle) => handleErrors(handle).pipe(Effect.provide(services))),
      ),
    };
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        Cloudflare.R2.ReadWriteBucketBinding,
        Cloudflare.Queues.WriteQueueBinding,
        Cloudflare.D1.QueryDatabaseBinding,
      ),
    ),
  ),
);
