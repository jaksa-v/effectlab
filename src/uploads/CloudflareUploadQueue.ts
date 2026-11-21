import * as Cloudflare from "@alchemy.run/cloudflare";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { infraError } from "../InfraError.ts";
import type { Upload } from "./Upload.ts";
import { UploadQueue } from "./UploadQueue.ts";

export const Queue = Cloudflare.Queues.Queue("UploadJobs");
export const DeadLetterQueue = Cloudflare.Queues.Queue("UploadJobsDeadLetters");

export const layer = (queue: Cloudflare.Queues.WriteQueueClient) =>
  Layer.effect(
    UploadQueue,
    Effect.gen(function* () {
      const withRuntime = Effect.provideService(RuntimeContext, yield* RuntimeContext);

      const enqueue = Effect.fn("UploadQueue.enqueue")(function* (upload: Upload) {
        yield* queue.send(upload).pipe(withRuntime, infraError("UploadQueue.enqueue"));
      });

      return UploadQueue.of({ enqueue });
    }),
  );
