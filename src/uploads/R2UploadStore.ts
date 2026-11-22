import * as Cloudflare from "@alchemy.run/cloudflare";
import { RuntimeContext } from "alchemy/RuntimeContext";
import { Stage } from "alchemy/Stage";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { infraError } from "../InfraError.ts";
import type { Upload, UploadId } from "./Upload.ts";
import { UploadNotFound, UploadStore } from "./UploadStore.ts";

export const Bucket = Cloudflare.R2.Bucket(
  "Uploads",
  Effect.map(Stage, (stage) => ({ forceDestroy: stage !== "prod" })),
);

const key = (id: UploadId) => `uploads/${id}`;

export const layer = (bucket: Cloudflare.R2.ReadWriteBucketClient) =>
  Layer.effect(
    UploadStore,
    Effect.gen(function* () {
      const withRuntime = Effect.provideService(RuntimeContext, yield* RuntimeContext);

      const put = Effect.fn("UploadStore.put")(function* (upload: Upload, bytes: Uint8Array) {
        yield* bucket
          .put(key(upload.id), bytes, { httpMetadata: { contentType: upload.contentType } })
          .pipe(withRuntime, infraError("UploadStore.put"));
      });

      const get = Effect.fn("UploadStore.get")(function* (id: UploadId) {
        const object = yield* bucket.get(key(id)).pipe(withRuntime, infraError("UploadStore.get"));
        if (object === null) return yield* new UploadNotFound({ id });
        return yield* object.bytes().pipe(infraError("UploadStore.get"));
      });

      return UploadStore.of({ put, get });
    }),
  );
