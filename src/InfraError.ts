import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export class InfraError extends Schema.TaggedError<InfraError>()("InfraError", {
  operation: Schema.String,
  cause: Schema.Defect(),
}) {}

export const infraError =
  (operation: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.mapError(effect, (cause) => new InfraError({ operation, cause }));
