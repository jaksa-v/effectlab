import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as CloudflareUploadQueue from "../uploads/CloudflareUploadQueue.ts";
import { Upload } from "../uploads/Upload.ts";

const decodeUpload = Schema.decodeUnknownEffect(Upload);

export default Cloudflare.Worker(
  "Processor",
  { main: import.meta.url },
  Effect.gen(function* () {
    const jobs = yield* CloudflareUploadQueue.Queue;
    yield* Cloudflare.Queues.consumeQueueMessages(jobs, (messages) =>
      Stream.runForEach(messages, (message) =>
        decodeUpload(message.body).pipe(
          Effect.flatMap((upload) => Effect.logInfo("received upload", upload)),
        ),
      ),
    );
    return {};
  }).pipe(Effect.provide(Cloudflare.Queues.EventSourceLive)),
);
