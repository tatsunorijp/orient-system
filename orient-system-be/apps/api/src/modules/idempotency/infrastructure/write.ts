import { sql, type SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { AccessError, currentPermission } from "../../access/index.ts";
import { OperationFailure, runOperation } from "../../../shared/failure.ts";
import {
  PreconditionFailed,
  type IdempotentWrite,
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

export type WritePlan =
  | { kind: "rejected"; error: Error }
  | { kind: "noop"; condition: SQL; response: unknown }
  | {
      kind: "change";
      condition?: SQL;
      writes: readonly [SQL, ...SQL[]];
      audit: { action: string; resourceId: string };
      response: unknown;
    };

const now = sql.raw(databaseTime);
const expired = sql.raw(expiryPredicate);
const dialect = new SQLiteSyncDialect();
const encoder = new TextEncoder();
function prepare(db: D1Database, statement: SQL) {
  const query = dialect.sqlToQuery(statement);
  if (query.params.length > 100 || query.sql.length > 16_000)
    throw new OperationFailure("database");
  let budget = 128 * 1024;
  for (const value of query.params) {
    if (value === null || Number.isFinite(value)) continue;
    if (typeof value !== "string" || value.length > 65_536)
      throw new OperationFailure("database");
    const bytes = encoder.encode(value).length;
    budget -= bytes;
    if (bytes > 65_536 || budget < 0) throw new OperationFailure("database");
  }
  return db.prepare(query.sql).bind(...query.params);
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
      prepare(
        db,
        sql`SELECT denial, request_hash, response_status, response_body
        FROM (${permission}) AS permission LEFT JOIN idempotency_records
        ON denial IS NULL AND ${scope} AND NOT (${expired})`,
      ).first<Lookup>(),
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
    if (plan.kind === "noop" && !plan.condition)
      throw new OperationFailure("database");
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
    if (plan.condition)
      batch.push(
        sql`INSERT INTO write_assertions SELECT 'precondition' WHERE NOT coalesce((${plan.condition}), 0)`,
      );
    if (plan.kind === "change") {
      if (!plan.writes.length || plan.writes.length > 16)
        throw new OperationFailure("database");
      // changes() refers to the immediately preceding top-level DML, excluding
      // trigger effects. Every required statement must affect exactly one row.
      for (const write of plan.writes) {
        batch.push(
          write,
          sql`INSERT INTO write_assertions SELECT 'precondition' WHERE changes() <> 1`,
        );
      }
      batch.push(
        sql`INSERT INTO audit_logs(id,actor_user_id,action,resource_id,request_id,created_at)
          VALUES (${crypto.randomUUID()},${actorId},${plan.audit.action},${plan.audit.resourceId},${requestId},${now})`,
        sql`INSERT INTO write_assertions SELECT 'audit' WHERE changes() <> 1`,
      );
    }
    // Strict insertion arbitrates concurrent winners. A duplicate aborts
    // the entire batch, including any business writes and audit above.
    batch.push(
      sql`INSERT INTO idempotency_records(actor_id,operation,key,request_hash,response_status,response_body,created_at,expires_at)
        SELECT ${actorId},${op.name},${key},${hash},${result.status},${result.body},${now},${now}+${ttl}
        WHERE EXISTS (${authorized})`,
      sql`INSERT INTO write_assertions SELECT 'completion' WHERE changes() <> 1`,
    );
    const statements = batch.map((statement) => prepare(db, statement));
    try {
      const acknowledgement = await db.batch(statements);
      if (
        acknowledgement.length !== statements.length ||
        acknowledgement.some((r) => !r.success)
      )
        throw new OperationFailure("database");
    } catch (error) {
      if (
        error instanceof Error &&
        /CHECK constraint failed: idempotency_precondition_failed\b/.test(
          error.message,
        )
      )
        throw new PreconditionFailed();
      throw new OperationFailure("database");
    }
    return result;
  }
  return { lookup, commit };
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
