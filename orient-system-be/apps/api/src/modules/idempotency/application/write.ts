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

// Adapters translate this into the operation's version/reference conflict.
export class PreconditionFailed extends Error {}
