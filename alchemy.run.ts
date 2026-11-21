import * as Alchemy from "alchemy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import Api from "./src/workers/api.ts";
import Processor from "./src/workers/processor.ts";

export default Alchemy.Stack(
  "Effectlab",
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* () {
    const api = yield* Api;
    yield* Processor;
    return { url: api.url };
  }),
);
