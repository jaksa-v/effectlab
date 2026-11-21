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

const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));

const matches = (bytes: Uint8Array, offset: number, signature: ReadonlyArray<number>) =>
  signature.every((byte, i) => bytes[offset + i] === byte);

export const detectImageType = (bytes: Uint8Array): ImageType | undefined => {
  if (matches(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (matches(bytes, 0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (matches(bytes, 0, ascii("GIF8"))) return "image/gif";
  if (matches(bytes, 0, ascii("RIFF")) && matches(bytes, 8, ascii("WEBP"))) return "image/webp";
  return undefined;
};
