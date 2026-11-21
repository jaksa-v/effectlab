import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { readDimensions } from "./ImageHeader.ts";
import { type Upload, UploadId } from "./Upload.ts";
import { UploadStore } from "./UploadStore.ts";

export class UnreadableImage extends Schema.TaggedError<UnreadableImage>()("UnreadableImage", {
  id: UploadId,
}) {}

export const processUpload = Effect.fn("processUpload")(function* (upload: Upload) {
  const store = yield* UploadStore;
  const bytes = yield* store.get(upload.id);
  const dimensions = readDimensions(bytes, upload.contentType);
  if (dimensions === undefined) return yield* new UnreadableImage({ id: upload.id });
  return { ...upload, ...dimensions };
});
