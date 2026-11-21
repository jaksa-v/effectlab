import type { ImageType } from "./Upload.ts";

export interface Dimensions {
  readonly width: number;
  readonly height: number;
}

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

export const readDimensions = (bytes: Uint8Array, type: ImageType): Dimensions | undefined => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  switch (type) {
    case "image/png":
      return pngDimensions(view);
    case "image/gif":
      return gifDimensions(view);
    case "image/webp":
      return webpDimensions(bytes, view);
    case "image/jpeg":
      return jpegDimensions(view);
  }
};

const pngDimensions = (view: DataView): Dimensions | undefined =>
  view.byteLength < 24 ? undefined : { width: view.getUint32(16), height: view.getUint32(20) };

const gifDimensions = (view: DataView): Dimensions | undefined =>
  view.byteLength < 10
    ? undefined
    : { width: view.getUint16(6, true), height: view.getUint16(8, true) };

const webpDimensions = (bytes: Uint8Array, view: DataView): Dimensions | undefined => {
  if (view.byteLength < 30) return undefined;
  if (matches(bytes, 12, ascii("VP8 "))) {
    return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  }
  if (matches(bytes, 12, ascii("VP8L"))) {
    const bits = view.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (matches(bytes, 12, ascii("VP8X"))) {
    const uint24 = (offset: number) =>
      view.getUint16(offset, true) | (view.getUint8(offset + 2) << 16);
    return { width: uint24(24) + 1, height: uint24(27) + 1 };
  }
  return undefined;
};

const isStartOfFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

const jpegDimensions = (view: DataView): Dimensions | undefined => {
  let offset = 2;
  while (offset + 9 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) return undefined;
    const marker = view.getUint8(offset + 1);
    if (marker === 0xff) {
      offset += 1;
    } else if (isStartOfFrame(marker)) {
      return { width: view.getUint16(offset + 7), height: view.getUint16(offset + 5) };
    } else {
      offset += 2 + view.getUint16(offset + 2);
    }
  }
  return undefined;
};
