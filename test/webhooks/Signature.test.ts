import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { generateSecret, sign, TOLERANCE_SECONDS, verify } from "../../src/webhooks/Signature.ts";

const secret = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const message = {
  id: "msg_p5jXN8AQM9LWM0D4loKWxJek",
  timestamp: 1614265330,
  body: '{"test": 2432232314}',
};
const reference = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=";

const atSigningTime = TestClock.setTime(message.timestamp * 1000);

describe("Signature", () => {
  it.effect("matches the Standard Webhooks reference signature", () =>
    Effect.gen(function* () {
      expect(yield* sign(secret, message)).toBe(reference);
    }),
  );

  it.effect("accepts a matching signature among several", () =>
    Effect.gen(function* () {
      yield* atSigningTime;
      yield* verify(secret, message, `v1,bm90IGl0 ${reference}`);
    }),
  );

  it.effect("rejects a tampered body or a different secret", () =>
    Effect.gen(function* () {
      yield* atSigningTime;
      const tampered = yield* Effect.flip(
        verify(secret, { ...message, body: '{"test": 1}' }, reference),
      );
      const otherSecret = yield* Effect.flip(verify(generateSecret(), message, reference));
      expect([tampered.reason, otherSecret.reason]).toEqual([
        "no matching signature",
        "no matching signature",
      ]);
    }),
  );

  it.effect("rejects timestamps outside the tolerance window", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime((message.timestamp + TOLERANCE_SECONDS + 1) * 1000);
      const error = yield* Effect.flip(verify(secret, message, reference));
      expect(error.reason).toBe("timestamp outside the tolerance window");
    }),
  );
});
