import { describe, expect, it } from "@effect/vitest";
import { detectImageType, readDimensions } from "../../src/uploads/ImageHeader.ts";
import { fixture } from "../fixtures.ts";

describe("ImageHeader", () => {
  it.each([
    ["5x3.png", "image/png"],
    ["5x3.jpg", "image/jpeg"],
    ["5x3.gif", "image/gif"],
    ["5x3-lossy.webp", "image/webp"],
    ["5x3-lossless.webp", "image/webp"],
    ["5x3-extended.webp", "image/webp"],
  ] as const)("reads the type and dimensions of %s", (name, type) => {
    const bytes = fixture(name);
    expect(detectImageType(bytes)).toBe(type);
    expect(readDimensions(bytes, type)).toEqual({ width: 5, height: 3 });
  });

  it("returns undefined for a truncated header", () => {
    expect(readDimensions(fixture("5x3.png").subarray(0, 20), "image/png")).toBeUndefined();
    expect(readDimensions(fixture("5x3.jpg").subarray(0, 40), "image/jpeg")).toBeUndefined();
  });
});
