import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import { InfraError } from "../InfraError.ts";
import { Code, Link } from "./Link.ts";

export class CodeTaken extends Schema.TaggedError<CodeTaken>()("CodeTaken", { code: Code }) {}

export class LinkNotFound extends Schema.TaggedError<LinkNotFound>()("LinkNotFound", {
  code: Code,
}) {}

export interface LinkStoreShape {
  readonly create: (link: Link) => Effect.Effect<void, CodeTaken | InfraError>;
  readonly get: (code: Code) => Effect.Effect<Link, LinkNotFound | InfraError>;
  readonly recordClick: (code: Code) => Effect.Effect<void>;
  readonly clicks: (code: Code) => Effect.Effect<number, InfraError>;
}

export class LinkStore extends Context.Service<LinkStore, LinkStoreShape>()("effectlab/LinkStore") {
  static readonly layerMemory = Layer.effect(
    LinkStore,
    Effect.gen(function* () {
      const links = yield* Ref.make<ReadonlyMap<Code, Link>>(new Map());
      const counts = yield* Ref.make<ReadonlyMap<Code, number>>(new Map());

      const create = Effect.fn("LinkStore.create")(function* (link: Link) {
        const inserted = yield* Ref.modify(links, (map) =>
          map.has(link.code) ? [false, map] : [true, new Map(map).set(link.code, link)],
        );
        if (!inserted) return yield* new CodeTaken({ code: link.code });
      });

      const get = Effect.fn("LinkStore.get")(function* (code: Code) {
        const link = (yield* Ref.get(links)).get(code);
        if (link === undefined) return yield* new LinkNotFound({ code });
        return link;
      });

      const recordClick = Effect.fn("LinkStore.recordClick")(function* (code: Code) {
        yield* Ref.update(counts, (map) => new Map(map).set(code, (map.get(code) ?? 0) + 1));
      });

      const clicks = Effect.fn("LinkStore.clicks")(function* (code: Code) {
        return (yield* Ref.get(counts)).get(code) ?? 0;
      });

      return LinkStore.of({ create, get, recordClick, clicks });
    }),
  );
}
