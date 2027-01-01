import { sql, type SQL } from "drizzle-orm";
import { maxStatements, prepare } from "./batch.ts";
import { AccessError, currentPermission } from "../../access/index.ts";
import { OperationFailure, runOperation } from "../../../shared/failure.ts";
import {
  assertionReasons,
  PreconditionFailed,
  type IdempotentWrite,
  type PreconditionReason,
  type WriteContext,
} from "../application/write.ts";
import { identify } from "../domain/fingerprint.ts";
import {
  IdempotencyError,
  retention,
  type Operation,
  type SemanticInput,
} from "../domain/request.ts";
import { databaseTime, expiryPredicate } from "./expiry.ts";
import { snapshot } from "./snapshot.ts";

export interface Assertion {
  condition: SQL;
  reason: (typeof assertionReasons)[number];
}

export interface WriteStep {
  statement: SQL;
  expectedChanges: number;
}

type RequiredList<T> = readonly [T, ...T[]];

export type WritePlan =
  | { kind: "rejected"; error: Error }
  | { kind: "noop"; preconditions: RequiredList<Assertion>; response: unknown }
  | {
      kind: "change";
      preconditions: RequiredList<Assertion>;
      writes: RequiredList<WriteStep>;
      audit: { action: string; resourceId: string };
      postconditions: RequiredList<SQL>;
      response: unknown;
    };

const now = sql.raw(databaseTime);
const expired = sql.raw(expiryPredicate);
const maxStepChanges = 10_000;
const maxBatchChanges = 20_000;

// Limit each list before expanding it. prepare() checks the entire batch.
function required<T>(items: readonly T[]) {
  if (!items.length || items.length > maxStatements)
    throw new OperationFailure("database");
  return items;
}

function assertThat(
  condition: SQL,
  failure: Assertion["reason"] | "postcondition",
) {
  return sql`INSERT INTO write_assertions SELECT ${failure} WHERE NOT coalesce((${condition}), 0)`;
}

function appendChange(batch: SQL[], writes: readonly WriteStep[]) {
  let total = 0;
  for (const { statement, expectedChanges } of writes) {
    if (
      !Number.isSafeInteger(expectedChanges) ||
      expectedChanges < 0 ||
      expectedChanges > maxStepChanges ||
      total + expectedChanges > maxBatchChanges
    )
      throw new OperationFailure("database");
    total += expectedChanges;
    // No intervening SQL. SQLite counts direct DML only, excluding triggers.
    batch.push(
      statement,
      sql`INSERT INTO write_assertions SELECT 'AFFECTED_ROWS_MISMATCH' WHERE changes() <> ${expectedChanges}`,
    );
  }
  // An empty secondary set is valid. A wholly empty effect needs a guarded noop.
  if (!total) throw new OperationFailure("database");
}

type Lookup = {
  denial: "SESSION_EXPIRED" | "FORBIDDEN" | null;
  request_hash: string | null;
  response_status: number | null;
  response_body: string | null;
};

function scoped(
  db: D1Database,
  op: Operation,
  { actor, key, requestId }: WriteContext,
  hash: string,
) {
  const actorId = actor.user.id;
  const scope = sql`actor_id=${actorId} AND operation=${op.name} AND key=${key}`;
  // Capture the same identity for both queries and for the batch. SQLite
  // reevaluates the clock, session and roles on every use of this fragment.
  const permission = currentPermission(actor, op.roles);

  async function lookup() {
    const row = await runOperation("database", () =>
      prepare(db, [
        sql`SELECT denial, request_hash, response_status, response_body
        FROM (${permission}) AS permission LEFT JOIN idempotency_records
        ON denial IS NULL AND ${scope} AND NOT (${expired})`,
      ])[0].first<Lookup>(),
    );
    if (!row) throw new AccessError("UNAUTHENTICATED");
    if (row.denial) throw new AccessError(row.denial);
    if (row.request_hash === null) return null;
    if (row.request_hash !== hash)
      throw new IdempotencyError("IDEMPOTENCY_CONFLICT");
    return snapshot(op, row.response_status, row.response_body);
  }

  async function commit(
    plan: Exclude<WritePlan, { kind: "rejected" }>,
    ttl: number,
  ) {
    const result = snapshot(
      op,
      op.status,
      plan.response === null ? null : JSON.stringify(plan.response),
    );
    const authorized = sql`SELECT 1 FROM (${permission}) WHERE denial IS NULL`;
    const batch = [
      sql`INSERT INTO write_assertions SELECT 'authorization' WHERE NOT EXISTS (${authorized})`,
      sql`DELETE FROM idempotency_records WHERE ${scope} AND ${expired}`,
    ];
    const reasons: PreconditionReason[] = [];
    for (const { condition, reason } of required(plan.preconditions)) {
      if (!assertionReasons.includes(reason))
        throw new OperationFailure("database");
      reasons.push(reason);
      batch.push(assertThat(condition, reason));
    }
    if (plan.kind === "change") {
      reasons.push("AFFECTED_ROWS_MISMATCH");
      appendChange(batch, required(plan.writes));
      batch.push(
        sql`INSERT INTO audit_logs(id,actor_user_id,action,resource_id,request_id,created_at)
          VALUES (${crypto.randomUUID()},${actorId},${plan.audit.action},${plan.audit.resourceId},${requestId},${now})`,
        sql`INSERT INTO write_assertions SELECT 'audit' WHERE changes() <> 1`,
      );
      // Check the predicted state after business and audit triggers have run.
      // A broken prediction is an invariant failure, never a client conflict.
      for (const condition of required(plan.postconditions))
        batch.push(assertThat(condition, "postcondition"));
    } else if (plan.kind !== "noop") throw new OperationFailure("database");
    // Strict insertion arbitrates concurrent winners. A duplicate aborts
    // the entire batch, including any business writes and audit above.
    batch.push(
      sql`INSERT INTO idempotency_records(actor_id,operation,key,request_hash,response_status,response_body,created_at,expires_at)
        SELECT ${actorId},${op.name},${key},${hash},${result.status},${result.body},${now},${now}+${ttl}
        WHERE EXISTS (${authorized})`,
      sql`INSERT INTO write_assertions SELECT 'completion' WHERE changes() <> 1`,
    );
    const statements = prepare(db, batch);
    try {
      const acknowledgement = await db.batch(statements);
      if (
        acknowledgement.length !== statements.length ||
        acknowledgement.some((r) => !r.success)
      )
        throw new OperationFailure("database");
    } catch (error) {
      // Match only complete, reserved trigger errors emitted by migration 0006.
      // Provider format changes and unrelated SQL constraints fail closed.
      if (error instanceof Error) {
        const reason = reasons.find(
          (name) =>
            error.message ===
            `D1_ERROR: IDEMPOTENCY_${name}: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_TRIGGER)`,
        );
        if (reason) throw new PreconditionFailed(reason);
      }
      throw new OperationFailure("database");
    }
    return result;
  }
  return { lookup, commit };
}

// A cross-resource upload must check the same authorized replay before
// reserving storage. Completion still goes through execute and its full batch.
export async function inspectWrite(
  db: D1Database,
  operation: Operation,
  context: WriteContext,
  input: SemanticInput,
) {
  const { hash } = await identify(operation, input);
  return {
    hash,
    completed: await scoped(db, operation, context, hash).lookup(),
  };
}

// Planning is read-only and runs outside the transaction. A plan supplies
// trusted, parameterized SQL, never a callback executing inside a transaction.
export function createD1Write<Input extends SemanticInput>(
  db: D1Database,
  operation: Operation,
  plan: (input: Pick<Input, keyof SemanticInput>) => Promise<WritePlan>,
): IdempotentWrite<Input> {
  const ttl = retention(operation);
  return {
    async execute(context, input) {
      const { hash, input: validated } = await identify(operation, input);
      const store = scoped(db, operation, context, hash);
      const existing = await store.lookup();
      if (existing) return existing;
      let failure: Error;
      try {
        const candidate = await plan(validated);
        if (candidate.kind !== "rejected")
          return await store.commit(candidate, ttl);
        failure = candidate.error;
      } catch (error) {
        failure =
          error instanceof PreconditionFailed ||
          error instanceof OperationFailure
            ? error
            : new OperationFailure("database");
      }
      // A competing caller may have won during planning, or the dispatched
      // batch may have committed before its acknowledgement was lost.
      const committed = await store.lookup();
      if (committed) return committed;
      throw failure;
    },
  };
}
