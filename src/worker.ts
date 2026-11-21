import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import { handler } from "./Api.ts";
import * as DurableLinkStore from "./DurableLinkStore.ts";

export default Cloudflare.Worker(
  "Api",
  { main: import.meta.url },
  Effect.gen(function* () {
    const links = yield* DurableLinkStore.LinkObject;
    return { fetch: handler.pipe(Effect.provide(DurableLinkStore.layer(links))) };
  }),
);
