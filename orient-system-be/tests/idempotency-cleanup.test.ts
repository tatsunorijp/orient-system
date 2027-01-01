import { afterEach, beforeEach, expect, test, vi } from "vitest";
import worker from "../apps/api/src/index.ts";
import { cleanupIdempotency } from "../apps/api/src/modules/idempotency/index.ts";
import {
  databaseTime,
  expiryPredicate,
} from "../apps/api/src/modules/idempotency/infrastructure/expiry.ts";
import { cleanupStatement } from "../apps/api/src/modules/idempotency/infrastructure/cleanup.ts";
import { db, env } from "./harness.ts";
import { actor, adapter, fixture, increment } from "./idempotency-fixture.ts";

beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

async function backlog(size: number) {
  const { user } = await actor();
  await db
    .prepare(
      `WITH RECURSIVE numbers(i) AS
    (SELECT 1 UNION ALL SELECT i+1 FROM numbers WHERE i<?)
    INSERT INTO idempotency_records
    SELECT ?, 'test.backlog.v1',printf('aaaaaaaa-aaaa-4aaa-8aaa-%012d',i),?,204,NULL,0,i
    FROM numbers`,
    )
    .bind(size, user.id, "b".repeat(64))
    .run();
  return user.id;
}

test("DB-20 expiry index bounds each deletion and five 500-row batches leave the newest backlog", async () => {
  const explain = await db
    .prepare("EXPLAIN QUERY PLAN " + cleanupStatement)
    .bind(500)
    .raw();
  expect(JSON.stringify(explain)).toContain("idempotency_expiry");
  const { context, input, state } = await fixture();
  await adapter().execute(context, input);
  const original = await state();
  const id = await backlog(2502);
  try {
    expect(await cleanupIdempotency(db)).toBe(2500);
    expect(
      await db
        .prepare(
          "SELECT expires_at FROM idempotency_records WHERE actor_id=? ORDER BY expires_at",
        )
        .bind(id)
        .raw(),
    ).toEqual([[2501], [2502]]);
    const concurrent = await Promise.all([
      cleanupIdempotency(db),
      cleanupIdempotency(db),
    ]);
    expect(concurrent[0] + concurrent[1]).toBe(2);
    expect(await cleanupIdempotency(db)).toBe(0);
    expect(await state()).toEqual(original);
  } finally {
    await db
      .prepare("DELETE FROM idempotency_records WHERE actor_id=?")
      .bind(id)
      .run();
  }
});

test("DB-20 overlapping cleanup and expired replacement keep the live winner", async () => {
  const { context, input, state } = await fixture();
  await adapter().execute(context, input);
  await db
    .prepare(
      "UPDATE idempotency_records SET created_at=0,expires_at=1 WHERE key=?",
    )
    .bind(context.key)
    .run();
  input.body.expectedVersion = 2;
  let cleanup: Promise<number> | undefined;
  const result = await adapter(async (input) => {
    const plan = await increment()(input);
    cleanup = cleanupIdempotency(db);
    return plan;
  }).execute(context, input);
  expect(await cleanup).toBeDefined();
  await cleanupIdempotency(db);
  const after = await state();
  expect(after.records).toHaveLength(1);
  expect(after.records[0].response_body).toBe(result.body);
  expect(after.audits).toHaveLength(2);
});

test.each(["neither", "access", "idempotency", "both"])(
  "DB-24 scheduler awaits both cleanups when %s fails and logs safe metadata",
  async (mode) => {
    const id = await backlog(1);
    await db.prepare("INSERT INTO login_limits VALUES (?,0,1)").bind(id).run();
    const failAccess = mode === "both" || mode === "access";
    const failRecords = mode === "both" || mode === "idempotency";
    const DB = new Proxy(db, {
      get(target, key) {
        if (key !== "prepare") return Reflect.get(target, key);
        return (statement: string) => {
          if (
            (failAccess && statement.includes("login_limits")) ||
            (failRecords && statement.includes("idempotency_records"))
          )
            throw new Error("private db failure " + id);
          return target.prepare(statement);
        };
      },
    });
    try {
      const call = worker.scheduled({} as ScheduledController, { ...env, DB });
      if (mode === "neither") await call;
      else
        await expect(call).rejects.toThrow(
          failAccess ? "Access cleanup failed" : "Idempotency cleanup failed",
        );
      expect(
        await db
          .prepare("SELECT count(*) AS n FROM login_limits WHERE source=?")
          .bind(id)
          .first("n"),
      ).toBe(Number(failAccess));
      expect(
        await db
          .prepare(
            "SELECT count(*) AS n FROM idempotency_records WHERE actor_id=?",
          )
          .bind(id)
          .first("n"),
      ).toBe(Number(failRecords));
      expect(console.error).toHaveBeenCalledTimes(
        Number(failAccess) + Number(failRecords),
      );
      const logs = [
        ...vi.mocked(console.error).mock.calls,
        ...vi.mocked(console.info).mock.calls,
      ];
      expect(logs).toHaveLength(3);
      for (const action of [
        "access.cleanup",
        "idempotency.cleanup",
        "media.cleanup",
      ])
        expect(logs).toContainEqual([
          expect.objectContaining({
            action,
            instance: env.INSTANCE,
            requestId: expect.any(String),
            durationMs: expect.any(Number),
          }),
        ]);
      for (const text of [
        id,
        "private db failure",
        "b".repeat(64),
        "aaaaaaaa-aaaa",
        "login_limits",
      ])
        expect(JSON.stringify(logs)).not.toContain(text);
    } finally {
      await db.batch([
        db.prepare("DELETE FROM login_limits WHERE source=?").bind(id),
        db.prepare("DELETE FROM idempotency_records WHERE actor_id=?").bind(id),
      ]);
    }
  },
);

test("DB-19 D1 evaluates the same expiry boundary one millisecond before, at and after the deadline", async () => {
  // SQLite holds 'now' steady across the entire statement.
  expect(
    await db
      .prepare(
        `WITH deadlines(expires_at) AS (VALUES (${databaseTime}+1),(${databaseTime}),(${databaseTime}-1))
    SELECT ${expiryPredicate} FROM deadlines ORDER BY expires_at DESC`,
      )
      .raw(),
  ).toEqual([[0], [1], [1]]);
});
