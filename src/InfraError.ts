import * as Schema from "effect/Schema";

export class InfraError extends Schema.TaggedError<InfraError>()("InfraError", {
  operation: Schema.String,
  cause: Schema.Defect(),
}) {}
