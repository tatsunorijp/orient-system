import type { ActorContext } from "../../access/index.ts";
import type { IdempotencyKey, SemanticInput } from "../domain/request.ts";

export type Snapshot =
  { status: 200 | 201; body: string } | { status: 204; body: null };

export type WriteContext = {
  actor: ActorContext;
  key: IdempotencyKey;
  requestId: string;
};

export interface IdempotentWrite<Input extends SemanticInput> {
  execute(context: WriteContext, input: Input): Promise<Snapshot>;
}

export const assertionReasons = [
  "VERSION_MISMATCH",
  "REFERENCE_CHANGED",
  "UNIQUE_CONFLICT",
  "MEMBERSHIP_CHANGED",
] as const;

export type PreconditionReason =
  (typeof assertionReasons)[number] | "AFFECTED_ROWS_MISMATCH";

// Only the operation adapter knows which conflicts it can safely translate.
export class PreconditionFailed extends Error {
  readonly reason: PreconditionReason;

  constructor(reason: PreconditionReason) {
    super(reason);
    this.reason = reason;
  }
}
