import * as Cloudflare from "@alchemy.run/cloudflare";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { StoreError } from "../StoreError.ts";
import type { Upload } from "./Upload.ts";
import { UploadStore } from "./UploadStore.ts";

export const Bucket = Cloudflare.R2.Bucket("Uploads");

export const layer = (bucket: Cloudflare.R2.ReadWriteBucketClient) =>
  Layer.effect(
    UploadStore,
    Effect.gen(function* () {
      const runtime = yield* RuntimeContext;

      const put = Effect.fn("UploadStore.put")(function* (upload: Upload, bytes: Uint8Array) {
        yield* bucket
          .put(`uploads/${upload.id}`, bytes, { httpMetadata: { contentType: upload.contentType } })
          .pipe(
            Effect.provideService(RuntimeContext, runtime),
            Effect.mapError((cause) => new StoreError({ operation: "put", cause })),
          );
      });

      return UploadStore.of({ put });
    }),
  );
