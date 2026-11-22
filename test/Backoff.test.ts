import { describe, expect, it } from "@effect/vitest";
import { backoffSeconds } from "../src/Backoff.ts";

describe("backoffSeconds", () => {
  it("doubles the ceiling per attempt with jitter in its upper half", () => {
    expect([backoffSeconds(1, 0), backoffSeconds(1, 1)]).toEqual([3, 5]);
    expect([backoffSeconds(3, 0), backoffSeconds(3, 1)]).toEqual([10, 20]);
  });

  it("caps the delay at five minutes", () => {
    expect([backoffSeconds(12, 0), backoffSeconds(12, 1)]).toEqual([150, 300]);
  });
});
