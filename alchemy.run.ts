import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as GitHub from "@alchemy.run/github";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import Api from "./src/workers/api.ts";
import Processor from "./src/workers/processor.ts";

const { PULL_REQUEST, HEAD_SHA } = process.env;

export default Alchemy.Stack(
  "Effectlab",
  {
    providers: Layer.mergeAll(Cloudflare.providers(), GitHub.providers()),
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    const api = yield* Api;
    yield* Processor;

    if (PULL_REQUEST) {
      yield* GitHub.Comment("PreviewComment", {
        owner: "jaksa-v",
        repository: "effectlab",
        issueNumber: Number(PULL_REQUEST),
        body: Output.interpolate`Preview of ${HEAD_SHA} is live at ${api.url}`,
      });
    }

    return { url: api.url };
  }),
);
