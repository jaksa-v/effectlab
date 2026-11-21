import * as Cloudflare from "@alchemy.run/cloudflare";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { InfraError } from "../InfraError.ts";
import type { Upload, UploadId } from "./Upload.ts";
import { UploadNotFound, UploadStore } from "./UploadStore.ts";

export const Bucket = Cloudflare.R2.Bucket("Uploads");

const key = (id: UploadId) => `uploads/${id}`;

export const layer = (bucket: Cloudflare.R2.ReadWriteBucketClient) =>
  Layer.effect(
    UploadStore,
    Effect.gen(function* () {
      const runtime = yield* RuntimeContext;
      const run = <A, E>(operation: string, effect: Effect.Effect<A, E, RuntimeContext>) =>
        effect.pipe(
          Effect.provideService(RuntimeContext, runtime),
          Effect.mapError((cause) => new InfraError({ operation, cause })),
        );

      const put = Effect.fn("UploadStore.put")(function* (upload: Upload, bytes: Uint8Array) {
        yield* run(
          "put",
          bucket.put(key(upload.id), bytes, {
            httpMetadata: { contentType: upload.contentType },
          }),
        );
      });

      const get = Effect.fn("UploadStore.get")(function* (id: UploadId) {
        const object = yield* run("get", bucket.get(key(id)));
        if (object === null) return yield* new UploadNotFound({ id });
        return yield* run("get", object.bytes());
      });

      return UploadStore.of({ put, get });
    }),
  );
