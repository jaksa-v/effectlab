import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { authorized } from "../Auth.ts";
import { errorResponse } from "../Http.ts";
import { Url } from "../Url.ts";
import { Code, Link, randomCode } from "./Link.ts";
import { LinkStore } from "./LinkStore.ts";

const CreateLink = Schema.Struct({ url: Url, code: Schema.optionalKey(Code) });
const CodeParams = Schema.Struct({ code: Code });

const notFound = () => Effect.succeed(errorResponse(404, "NotFound"));

const create = Effect.fn("LinkRoutes.create")(
  function* (request: HttpServerRequest.HttpServerRequest) {
    const store = yield* LinkStore;
    const body = yield* HttpServerRequest.schemaBodyJson(CreateLink);
    const createdAt = yield* DateTime.now;
    const origin = HttpServerRequest.toURL(request).pipe(
      Option.map((url) => url.origin),
      Option.getOrElse(() => ""),
    );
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
  },
  Effect.catchTag("CodeTaken", (e) =>
    Effect.succeed(errorResponse(409, "CodeTaken", `code "${e.code}" is taken`)),
  ),
);

// 302 rather than 301 so browsers don't cache the redirect and every click is counted.
const redirect = Effect.fn("LinkRoutes.redirect")(
  function* () {
    const store = yield* LinkStore;
    const { code } = yield* HttpRouter.schemaPathParams(CodeParams);
    const link = yield* store.get(code);
    yield* store.recordClick(code);
    return HttpServerResponse.redirect(link.url, { status: 302 });
  },
  Effect.catchTags({ SchemaError: notFound, LinkNotFound: notFound }),
);

const stats = Effect.fn("LinkRoutes.stats")(
  function* () {
    const store = yield* LinkStore;
    const { code } = yield* HttpRouter.schemaPathParams(CodeParams);
    const link = yield* store.get(code);
    const clicks = yield* store.clicks(code);
    return HttpServerResponse.jsonUnsafe({
      code,
      url: link.url,
      createdAt: DateTime.formatIso(link.createdAt),
      clicks,
    });
  },
  Effect.catchTags({ SchemaError: notFound, LinkNotFound: notFound }),
);

export const routes = HttpRouter.addAll([
  HttpRouter.route("POST", "/links", authorized(create)),
  HttpRouter.route("GET", "/links/:code/stats", authorized(stats)),
  HttpRouter.route("GET", "/:code", redirect),
]);
