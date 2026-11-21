import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { Code, Link, randomCode, Url } from "./Link.ts";
import { LinkStore } from "./LinkStore.ts";

const CreateLink = Schema.Struct({ url: Url, code: Schema.optionalKey(Code) });

const decodeCode = Schema.decodeOption(Code);

const errorResponse = (status: number, error: string, message?: string) =>
  HttpServerResponse.jsonUnsafe(message === undefined ? { error } : { error, message }, { status });

const createLink = Effect.fn("Api.createLink")(function* (origin: string) {
  const store = yield* LinkStore;
  const body = yield* HttpServerRequest.schemaBodyJson(CreateLink);
  const createdAt = yield* DateTime.now;
  const insert = (code: Code) =>
    store.create(Link.make({ code, url: body.url, createdAt })).pipe(Effect.as(code));

  const code =
    body.code === undefined
      ? yield* randomCode.pipe(
          Effect.flatMap(insert),
          Effect.retry({ times: 3, while: (e) => e._tag === "CodeTaken" }),
        )
      : yield* insert(body.code);

  return HttpServerResponse.jsonUnsafe(
    { code, url: body.url, shortUrl: `${origin}/${code}` },
    { status: 201 },
  );
});

// 302 rather than 301 so browsers don't cache the redirect and every click is counted.
const redirect = Effect.fn("Api.redirect")(function* (code: Code) {
  const store = yield* LinkStore;
  const link = yield* store.get(code);
  yield* store.recordClick(code);
  return HttpServerResponse.redirect(link.url, { status: 302 });
});

const stats = Effect.fn("Api.stats")(function* (code: Code) {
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

export const handler = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const url = Option.getOrUndefined(HttpServerRequest.toURL(request));
  if (url === undefined) return errorResponse(400, "InvalidRequest", "unparseable URL");

  if (request.method === "POST" && url.pathname === "/links") {
    return yield* createLink(url.origin);
  }
  if (request.method === "GET") {
    const statsPath = /^\/links\/([^/]+)\/stats$/.exec(url.pathname);
    const code = decodeCode(statsPath?.[1] ?? url.pathname.slice(1));
    if (Option.isSome(code)) return yield* statsPath ? stats(code.value) : redirect(code.value);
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
