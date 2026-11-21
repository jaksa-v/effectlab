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

export const Job = Schema.Union([
  Schema.Struct({ ...Upload.fields, status: Schema.Literal("received") }),
  Schema.Struct({
    ...Upload.fields,
    status: Schema.Literal("done"),
    width: Schema.Int,
    height: Schema.Int,
  }),
  Schema.Struct({ ...Upload.fields, status: Schema.Literal("failed"), error: Schema.String }),
]);
export type Job = typeof Job.Type;

export const toUpload = ({ id, contentType, size }: Job): Upload => ({ id, contentType, size });
