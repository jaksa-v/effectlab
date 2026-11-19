import * as Schema from "effect/Schema";

// The short code in `/:code`. URL-safe so it never needs escaping.
export const Code = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{4,32}$/)).pipe(
  Schema.brand("Code"),
);
export type Code = typeof Code.Type;

// An absolute http(s) URL, kept as a string so it round-trips through JSON as-is.
export const Url = Schema.String.check(
  Schema.makeFilter((s) => {
    const url = URL.parse(s);
    return (url?.protocol === "http:" || url?.protocol === "https:") || "must be an absolute http(s) URL";
  }),
);

export const Link = Schema.Struct({
  code: Code,
  url: Url,
  createdAt: Schema.DateTimeUtcFromString,
});
export interface Link extends Schema.Schema.Type<typeof Link> {}
