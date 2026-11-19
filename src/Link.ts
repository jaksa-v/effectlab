import * as Schema from "effect/Schema";

// The short code in `/:code`. URL-safe so it never needs escaping.
export const Code = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{4,32}$/)).pipe(
  Schema.brand("Code"),
);
export type Code = typeof Code.Type;

// A stored short link. `url` is validated at the HTTP boundary (milestone 3).
export const Link = Schema.Struct({
  code: Code,
  url: Schema.String,
  createdAt: Schema.DateTimeUtcFromString,
});
export interface Link extends Schema.Schema.Type<typeof Link> {}
