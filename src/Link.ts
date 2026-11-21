import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const Code = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{4,32}$/)).pipe(
  Schema.brand("Code"),
);
export type Code = typeof Code.Type;

export const Url = Schema.String.check(
  Schema.makeFilter((s) => {
    const protocol = URL.parse(s)?.protocol;
    return protocol === "http:" || protocol === "https:" || "must be an absolute http(s) URL";
  }),
);

export const Link = Schema.Struct({
  code: Code,
  url: Url,
  createdAt: Schema.DateTimeUtcFromString,
});
export interface Link extends Schema.Schema.Type<typeof Link> {}

const CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export const randomCode = Effect.sync(() => {
  const bytes = crypto.getRandomValues(new Uint8Array(7));
  return Code.make(Array.from(bytes, (b) => CODE_ALPHABET.charAt(b & 63)).join(""));
});
