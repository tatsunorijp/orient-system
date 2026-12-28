import type { UserRole } from "../../../../../../packages/access/roles.ts";
import {
  defaultRetentionMs,
  maxOperationLength,
  maxRetentionMs,
} from "../../../../../../packages/idempotency/policy.ts";

type Failure =
  | "IDEMPOTENCY_KEY_REQUIRED"
  | "INVALID_IDEMPOTENCY_KEY"
  | "IDEMPOTENCY_CONFLICT"
  | "VALIDATION_ERROR";

export class IdempotencyError extends Error {
  readonly code: Failure;
  constructor(code: Failure) {
    super(code);
    this.code = code;
  }
}

export type IdempotencyKey = string & {
  readonly __idempotencyKey: unique symbol;
};

export function parseKey(value: string | null): IdempotencyKey {
  if (value === null) throw new IdempotencyError("IDEMPOTENCY_KEY_REQUIRED");
  if (
    value.length !== 36 ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  )
    throw new IdempotencyError("INVALID_IDEMPOTENCY_KEY");
  return value.toLowerCase() as IdempotencyKey;
}

export type Operation = {
  readonly name: string;
  readonly method: "POST" | "PATCH" | "PUT" | "DELETE";
  readonly roles: readonly [UserRole, ...UserRole[]];
  readonly retentionMs?: number;
} & (
  | { readonly status: 204 }
  | {
      readonly status: 200 | 201;
      readonly accepts: (value: unknown) => boolean;
    }
);

export function retention(operation: Operation) {
  const ms = operation.retentionMs ?? defaultRetentionMs;
  if (
    operation.name.length > maxOperationLength ||
    !/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*\.v[1-9][0-9]*$/.test(operation.name) ||
    !Number.isSafeInteger(ms) ||
    ms < defaultRetentionMs ||
    ms > maxRetentionMs
  )
    throw new RangeError("Invalid write policy");
  return ms;
}

export type SemanticInput = {
  readonly path: object;
  readonly query: object;
  readonly body: unknown;
};
