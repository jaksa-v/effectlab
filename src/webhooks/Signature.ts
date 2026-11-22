import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

const SECRET_PREFIX = "whsec_";
export const TOLERANCE_SECONDS = 5 * 60;

export class InvalidSignature extends Schema.TaggedError<InvalidSignature>()("InvalidSignature", {
  reason: Schema.String,
}) {}

export interface SignedMessage {
  readonly id: string;
  readonly timestamp: number;
  readonly body: string;
}

export const generateSecret = () =>
  SECRET_PREFIX + Base64.encode(crypto.getRandomValues(new Uint8Array(24)));

const importKey = (secret: string) =>
  Effect.promise(() =>
    crypto.subtle.importKey(
      "raw",
      new Uint8Array(Result.getOrThrow(Base64.decode(secret.replace(SECRET_PREFIX, "")))),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"],
    ),
  );

const signedContent = ({ id, timestamp, body }: SignedMessage) =>
  new TextEncoder().encode(`${id}.${timestamp}.${body}`);

export const sign = Effect.fn("Signature.sign")(function* (secret: string, message: SignedMessage) {
  const key = yield* importKey(secret);
  const mac = yield* Effect.promise(() => crypto.subtle.sign("HMAC", key, signedContent(message)));
  return `v1,${Base64.encode(new Uint8Array(mac))}`;
});

export const verify = Effect.fn("Signature.verify")(function* (
  secret: string,
  message: SignedMessage,
  header: string,
) {
  const now = yield* Clock.currentTimeMillis;
  if (Math.abs(now / 1000 - message.timestamp) > TOLERANCE_SECONDS) {
    return yield* new InvalidSignature({ reason: "timestamp outside the tolerance window" });
  }
  const key = yield* importKey(secret);
  const content = signedContent(message);
  const candidates = header.split(" ").flatMap((entry) => {
    const [version, signature = ""] = entry.split(",");
    const decoded = Base64.decode(signature);
    return version === "v1" && Result.isSuccess(decoded) ? [new Uint8Array(decoded.success)] : [];
  });
  for (const candidate of candidates) {
    if (yield* Effect.promise(() => crypto.subtle.verify("HMAC", key, candidate, content))) return;
  }
  return yield* new InvalidSignature({ reason: "no matching signature" });
});
