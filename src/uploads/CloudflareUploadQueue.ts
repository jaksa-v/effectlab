import * as Cloudflare from "@alchemy.run/cloudflare";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { InfraError } from "../InfraError.ts";
import { DeadLetters } from "./UploadJobs.ts";
import { UploadQueue } from "./UploadQueue.ts";

export const Queue = Cloudflare.Queues.Queue("UploadJobs");
export const DeadLetterQueue = Cloudflare.Queues.Queue("UploadJobsDeadLetters");

const sender = (queue: Cloudflare.Queues.WriteQueueClient, operation: string) =>
  Effect.gen(function* () {
    const runtime = yield* RuntimeContext;
    return (body: unknown) =>
      queue.send(body).pipe(
        Effect.provideService(RuntimeContext, runtime),
        Effect.mapError((cause) => new InfraError({ operation, cause })),
      );
  });

export const layer = (queue: Cloudflare.Queues.WriteQueueClient) =>
  Layer.effect(
    UploadQueue,
    Effect.map(sender(queue, "enqueue"), (send) => UploadQueue.of({ enqueue: send })),
  );

export const deadLettersLayer = (queue: Cloudflare.Queues.WriteQueueClient) =>
  Layer.effect(
    DeadLetters,
    Effect.map(sender(queue, "dead-letter"), (send) => DeadLetters.of({ send })),
  );
