import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { Code, Link, randomCode, Url } from "./Link.ts";
import { LinkStore } from "./LinkStore.ts";

const CreateLink = Schema.Struct({ url: Url, code: Schema.optionalKey(Code) });

export const create = Effect.fn("LinkRoutes.create")(function* (origin: string) {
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
export const redirect = Effect.fn("LinkRoutes.redirect")(function* (code: Code) {
  const store = yield* LinkStore;
  const link = yield* store.get(code);
  yield* store.recordClick(code);
  return HttpServerResponse.redirect(link.url, { status: 302 });
});

export const stats = Effect.fn("LinkRoutes.stats")(function* (code: Code) {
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
