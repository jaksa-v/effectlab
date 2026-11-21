import * as Schema from "effect/Schema";

export const UploadId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("UploadId"));
export type UploadId = typeof UploadId.Type;

export const ImageType = Schema.Literals(["image/png", "image/jpeg", "image/gif", "image/webp"]);
export type ImageType = typeof ImageType.Type;

export const Upload = Schema.Struct({
  id: UploadId,
  contentType: ImageType,
  size: Schema.Int,
});
export interface Upload extends Schema.Schema.Type<typeof Upload> {}

export class UnsupportedMediaType extends Schema.TaggedError<UnsupportedMediaType>()(
  "UnsupportedMediaType",
  {},
) {}
