import * as Cloudflare from "@alchemy.run/cloudflare";
import { camelToSnake, snakeToCamel } from "effect/String";

export const Database = Cloudflare.D1.Database("Database", { migrations: "./migrations" });

export const sqlConfig = { transformQueryNames: camelToSnake, transformResultNames: snakeToCamel };
