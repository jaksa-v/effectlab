import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { sign } from "../src/webhooks/Signature.ts";

const program = Effect.gen(function* () {
  const [baseUrl, id = `evt_${crypto.randomUUID()}`, body = '{"hello":"world"}'] =
    process.argv.slice(2);
  if (baseUrl === undefined) return yield* Effect.die("usage: pnpm webhook <base-url> [id] [json]");
  const secret = yield* Config.Redacted("WEBHOOK_SECRET");
  const timestamp = Math.floor((yield* Clock.currentTimeMillis) / 1000);
  const signature = yield* sign(Redacted.value(secret), { id, timestamp, body });
  const response = yield* Effect.promise(() =>
    fetch(`${baseUrl}/webhooks`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "webhook-id": id,
        "webhook-timestamp": String(timestamp),
        "webhook-signature": signature,
      },
      body,
    }),
  );
  yield* Console.log(response.status, yield* Effect.promise(() => response.text()));
});

Effect.runPromise(program);
