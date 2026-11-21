import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import * as D1Client from "@effect/sql-d1/D1Client";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import * as D1JobStore from "../src/uploads/D1JobStore.ts";
import { JobStore } from "../src/uploads/JobStore.ts";

const migrations = new URL("../migrations/", import.meta.url);

const statement = (db: DatabaseSync, query: string, params: ReadonlyArray<SQLInputValue>) => ({
  bind: (...values: Array<SQLInputValue>) => statement(db, query, values),
  all: async () => ({ results: db.prepare(query).all(...params), success: true, meta: {} }),
});

const openDatabase = () => {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(migrations).toSorted()) {
    db.exec(readFileSync(new URL(file, migrations), "utf8"));
  }
  const d1 = { prepare: (query: string) => statement(db, query, []) };
  return d1 as unknown as D1Client.D1ClientConfig["db"];
};

export const sqliteJobStore = Layer.effect(
  JobStore,
  Effect.gen(function* () {
    return D1JobStore.make(yield* SqlClient.SqlClient);
  }),
).pipe(
  Layer.provide(
    Layer.unwrap(
      Effect.sync(() => D1Client.layer({ db: openDatabase(), ...D1JobStore.sqlConfig })),
    ),
  ),
);
