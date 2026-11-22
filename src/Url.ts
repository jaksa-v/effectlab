import * as Schema from "effect/Schema";

export const Url = Schema.String.check(
  Schema.makeFilter((s) => {
    const protocol = URL.parse(s)?.protocol;
    return protocol === "http:" || protocol === "https:" || "must be an absolute http(s) URL";
  }),
);
