import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { Code, Link } from "../../src/links/Link.ts";
import { LinkStore } from "../../src/links/LinkStore.ts";

const makeLink = (code: string) =>
  Effect.map(DateTime.now, (createdAt) =>
    Link.make({ code: Code.make(code), url: "https://effect.website", createdAt }),
  );

describe("LinkStore.layerMemory", () => {
  it.effect("returns a created link", () =>
    Effect.gen(function* () {
      const store = yield* LinkStore;
      const link = yield* makeLink("abcd");
      yield* store.create(link);
      expect(yield* store.get(link.code)).toEqual(link);
    }).pipe(Effect.provide(LinkStore.layerMemory)),
  );

  it.effect("rejects a taken code", () =>
    Effect.gen(function* () {
      const store = yield* LinkStore;
      const link = yield* makeLink("abcd");
      yield* store.create(link);
      const error = yield* Effect.flip(store.create(link));
      expect(error._tag).toBe("CodeTaken");
    }).pipe(Effect.provide(LinkStore.layerMemory)),
  );

  it.effect("fails with LinkNotFound for an unknown code", () =>
    Effect.gen(function* () {
      const store = yield* LinkStore;
      const error = yield* Effect.flip(store.get(Code.make("nope")));
      expect(error._tag).toBe("LinkNotFound");
    }).pipe(Effect.provide(LinkStore.layerMemory)),
  );

  it.effect("counts clicks per code", () =>
    Effect.gen(function* () {
      const store = yield* LinkStore;
      const a = Code.make("aaaa");
      yield* store.recordClick(a);
      yield* store.recordClick(a);
      expect(yield* store.clicks(a)).toBe(2);
      expect(yield* store.clicks(Code.make("bbbb"))).toBe(0);
    }).pipe(Effect.provide(LinkStore.layerMemory)),
  );
});
