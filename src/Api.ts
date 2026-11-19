import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { Code, Link, Url } from "./Link.ts";
import { LinkStore } from "./LinkStore.ts";

// POST /links body. `code` is optional: omit it to get a random one.
const CreateLink = Schema.Struct({ url: Url, code: Schema.optionalKey(Code) });

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

// 7 chars from 64 symbols: ~4.4e12 codes, so collisions are rare but possible.
const randomCode = Effect.sync(() =>
  Code.make(Array.from(crypto.getRandomValues(new Uint8Array(7)), (b) => ALPHABET.charAt(b & 63)).join("")),
);

const errorResponse = (status: number, error: string, message?: string) =>
  HttpServerResponse.jsonUnsafe({ error, ...(message === undefined ? {} : { message }) }, { status });

const createLink = (origin: string) =>
  Effect.gen(function* () {
    const store = yield* LinkStore;
    const body = yield* HttpServerRequest.schemaBodyJson(CreateLink);
    const createdAt = yield* DateTime.now;
    const insert = (code: Code) =>
      store.create(Link.make({ code, url: body.url, createdAt })).pipe(Effect.as(code));

    // A requested code that's taken is the caller's problem (409); a random one
    // that collides just gets rerolled.
    const code =
      body.code === undefined
        ? yield* Effect.flatMap(randomCode, insert).pipe(
            Effect.retry({ times: 3, while: (e) => e._tag === "CodeTaken" }),
          )
        : yield* insert(body.code);

    return HttpServerResponse.jsonUnsafe(
      { code, url: body.url, shortUrl: `${origin}/${code}` },
      { status: 201 },
    );
  });

// 302, not 301: browsers cache 301s, and every click should reach us to be counted.
const redirect = (code: Code) =>
  Effect.gen(function* () {
    const store = yield* LinkStore;
    const link = yield* store.get(code);
    yield* store.recordClick(code);
    return HttpServerResponse.redirect(link.url, { status: 302 });
  });

const stats = (code: Code) =>
  Effect.gen(function* () {
    const store = yield* LinkStore;
    const link = yield* store.get(code);
    const clicks = yield* store.clicks(code);
    return HttpServerResponse.jsonUnsafe({
      code,
      url: link.url,
      createdAt: DateTime.formatIso(link.createdAt),
      clicks,
    });
  });

// Decodes a path segment as a Code; anything else can't name a link.
const decodeCode = Schema.decodeOption(Code);

// The Worker's fetch handler: route, run, and turn every typed failure into a response.
export const handler = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const url = Option.getOrUndefined(HttpServerRequest.toURL(request));
  if (url === undefined) return errorResponse(400, "InvalidRequest", "unparseable URL");

  if (request.method === "POST" && url.pathname === "/links") {
    return yield* createLink(url.origin);
  }
  if (request.method === "GET") {
    // GET /links/:code/stats, otherwise GET /:code.
    const statsPath = /^\/links\/([^/]+)\/stats$/.exec(url.pathname);
    const code = decodeCode(statsPath?.[1] ?? url.pathname.slice(1));
    if (Option.isSome(code)) return yield* (statsPath ? stats(code.value) : redirect(code.value));
  }
  return errorResponse(404, "NotFound");
}).pipe(
  Effect.catchTags({
    SchemaError: (e) => Effect.succeed(errorResponse(400, "InvalidRequest", e.message)),
    CodeTaken: (e) => Effect.succeed(errorResponse(409, "CodeTaken", `code "${e.code}" is taken`)),
    LinkNotFound: () => Effect.succeed(errorResponse(404, "NotFound")),
    StoreError: (e) =>
      Effect.logError("store failure", e).pipe(Effect.as(errorResponse(500, "InternalError"))),
  }),
);
