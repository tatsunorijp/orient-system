import { sql } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { PreconditionFailed } from "../apps/api/src/modules/idempotency/index.ts";
import { parseKey } from "../apps/api/src/modules/idempotency/domain/request.ts";
import type { Bindings } from "../apps/api/src/env.ts";
import { db, migrate, server } from "./harness.ts";
import {
  actor,
  adapter,
  barrier,
  fixture,
  increment,
  operation,
  type Plan,
} from "./idempotency-fixture.ts";

test("DB-01/02/05 commit once and replay the exact original after later edits and deletion", async () => {
  const { id, context, input, state } = await fixture();
  const success = await adapter().execute(context, input);
  const original = await state();
  expect(original.product).toEqual({
    version: 2,
    stock_quantity_scaled: 1250,
    last_updated_at: expect.any(Number),
  });
  expect(original.audits).toEqual([
    expect.objectContaining({
      actor_user_id: context.actor.user.id,
      request_id: context.requestId,
      action: "test.increment",
    }),
  ]);
  expect(original.records).toEqual([
    expect.objectContaining({
      actor_id: context.actor.user.id,
      request_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      response_body: success.body,
      response_status: 200,
    }),
  ]);
  const record = original.records[0];
  expect(record.expires_at).toBe(Number(record.created_at) + 86400000);
  expect(JSON.parse(success.body!)).toEqual({
    data: {
      id,
      version: 2,
      stock: 1250,
      updated: original.product!.last_updated_at,
    },
  });
  const replay = () =>
    adapter().execute({ ...context, requestId: crypto.randomUUID() }, input);
  expect(await replay()).toEqual(success);
  expect(await state()).toEqual(original);
  await db.prepare("UPDATE products SET version=3 WHERE id=?").bind(id).run();
  expect(await replay()).toEqual(success);
  await db.batch([
    db.prepare("DELETE FROM product_inventory WHERE product_id=?").bind(id),
    db.prepare("DELETE FROM products WHERE id=?").bind(id),
  ]);
  expect(await replay()).toEqual(success);
  expect(await state()).toEqual({ ...original, product: null });
});

test("DB-06 overlapping identical calls return one winner", async () => {
  const { context, input, state } = await fixture();
  const plan = barrier();
  const [a, b] = await Promise.all([
    adapter(plan).execute(context, input),
    adapter(plan).execute(
      { ...context, requestId: crypto.randomUUID() },
      input,
    ),
  ]);
  expect(a).toEqual(b);
  const result = await state();
  expect(result.product).toMatchObject({
    stock_quantity_scaled: 1250,
    version: 2,
  });
  expect(result.audits).toHaveLength(1);
  expect(result.records).toHaveLength(1);
  expect(result.records[0].response_body).toBe(a.body);
});

test("DB-08 overlapping distinct keys compete on the same version", async () => {
  const { context, input, state, id } = await fixture();
  const plan = barrier();
  const keys = [context.key, parseKey(crypto.randomUUID())];
  const results = await Promise.allSettled(
    keys.map((key) => adapter(plan).execute({ ...context, key }, input)),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(results.find((r) => r.status === "rejected")?.reason).toBeInstanceOf(
    PreconditionFailed,
  );
  expect(
    await db
      .prepare("SELECT key FROM idempotency_records WHERE actor_id=?")
      .bind(context.actor.user.id)
      .raw(),
  ).toEqual([[keys[results.findIndex((r) => r.status === "fulfilled")]]]);
  expect((await state()).audits).toHaveLength(1);
  expect((await state()).product, id).toMatchObject({
    version: 2,
    stock_quantity_scaled: 1250,
  });
});

test("DB-10 zero rows on the second statement undo the first increment", async () => {
  const { context, input, state } = await fixture();
  input.body.expectedVersion = 2;
  const before = await state();
  await expect(adapter().execute(context, input)).rejects.toMatchObject({
    reason: "AFFECTED_ROWS_MISMATCH",
  });
  expect(await state()).toEqual(before);
});

test("DB-03 live reuse with a different target, body, version or query conflicts without planning", async () => {
  const { context, input, state } = await fixture();
  await adapter().execute(context, input);
  const before = await state();
  const plan = vi.fn(increment());
  for (const change of [
    { path: { id: crypto.randomUUID() } },
    { body: { ...input.body, amount: 1 } },
    { body: { ...input.body, expectedVersion: 2 } },
    { query: { expectedVersion: 2 } },
  ])
    await expect(
      adapter(plan).execute(context, { ...input, ...change }),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  expect(plan).not.toHaveBeenCalled();
  expect(await state()).toEqual(before);
});

test("DB-04 scope separates staff, operation and physical installation", async () => {
  const { context, input, state } = await fixture();
  await adapter().execute(context, input);
  const second = await actor();
  input.body.expectedVersion++;
  await adapter().execute({ ...context, actor: second }, input);
  input.body.expectedVersion++;
  await adapter(increment(), {
    ...operation,
    name: "test.stock.adjust.v1",
  }).execute(context, input);
  const result = await state();
  expect(result.product).toMatchObject({
    version: 4,
    stock_quantity_scaled: 1750,
  });
  expect(result.records).toHaveLength(3);
  expect(result.audits).toHaveLength(3);
  const other = (await server.getWorker<Bindings>("other").getEnv()).DB;
  await migrate(other);
  const isolated = await fixture(other, context.actor.user.id);
  isolated.context.key = context.key;
  await adapter(increment(other), operation, other).execute(
    isolated.context,
    isolated.input,
  );
  const local = await isolated.state();
  expect(local.product).toMatchObject({ version: 2 });
  expect(local.records).toHaveLength(1);
  expect(await state()).toEqual(result);
});

test.each([false, true])(
  "DB-07 final unique insert rolls back a different target and audit (reverse=%s)",
  async (reverse) => {
    const first = await fixture(),
      second = await fixture();
    const calls = reverse ? [second, first] : [first, second];
    const plan = barrier();
    const results = await Promise.allSettled(
      calls.map(({ input }) =>
        adapter(plan).execute(
          { ...first.context, requestId: crypto.randomUUID() },
          input,
        ),
      ),
    );
    const winner = results.findIndex((r) => r.status === "fulfilled");
    expect(winner).toBeGreaterThanOrEqual(0);
    expect(results[1 - winner]).toMatchObject({
      status: "rejected",
      reason: { code: "IDEMPOTENCY_CONFLICT" },
    });
    const won = await calls[winner].state(),
      lost = await calls[1 - winner].state();
    expect(won.product).toMatchObject({
      stock_quantity_scaled: 1250,
      version: 2,
    });
    expect(won.audits).toHaveLength(1);
    expect(lost.product).toMatchObject({
      stock_quantity_scaled: 1000,
      version: 1,
      last_updated_at: 100,
    });
    expect(lost.audits).toHaveLength(0);
    const { records } = await first.state();
    expect(records).toHaveLength(1);
    expect(JSON.parse(String(records[0].response_body)).data.id).toBe(
      calls[winner].id,
    );
  },
);

test.each([
  ["DB-09", "UPDATE", "products", "ABORT"],
  ["DB-11", "INSERT", "audit_logs", "ABORT"],
  ["DB-11", "INSERT", "audit_logs", "IGNORE"],
  ["DB-12", "INSERT", "idempotency_records", "ABORT"],
  ["DB-12", "INSERT", "idempotency_records", "IGNORE"],
])(
  "%s rollback on %s of %s with RAISE(%s) then retry safely",
  async (_case, verb, table, mode) => {
    const { context, input, state } = await fixture();
    const before = await state();
    const failure =
      mode === "IGNORE" ? "IGNORE" : "ABORT, 'private trigger fault'";
    await db
      .prepare(
        `CREATE TRIGGER fail_step BEFORE ${verb} ON ${table} BEGIN SELECT RAISE(${failure}); END`,
      )
      .run();
    try {
      await expect(adapter().execute(context, input)).rejects.toMatchObject({
        message: "database",
      });
      expect(await state()).toEqual(before);
    } finally {
      await db.prepare("DROP TRIGGER fail_step").run();
    }
    await adapter().execute(context, input);
    expect((await state()).records).toHaveLength(1);
    expect((await state()).audits).toHaveLength(1);
  },
);

test("trigger side effects cannot inflate required DML counts", async () => {
  const { context, input, state } = await fixture();
  await db
    .prepare(
      "CREATE TRIGGER secondary AFTER UPDATE ON products BEGIN UPDATE products SET sort_order=200 WHERE id=NEW.id; END",
    )
    .run();
  try {
    const before = await state();
    const candidate = await increment()(input);
    if (candidate.kind !== "change") throw new Error();
    candidate.writes[1].expectedChanges = 2;
    await expect(
      adapter(async () => candidate).execute(context, input),
    ).rejects.toMatchObject({
      reason: "AFFECTED_ROWS_MISMATCH",
    });
    expect(await state()).toEqual(before);
    expect(
      await db
        .prepare("SELECT sort_order FROM products WHERE id=?")
        .bind(input.path.id)
        .first("sort_order"),
    ).toBe(100);
    await adapter().execute(context, input);
    expect((await state()).records).toHaveLength(1);
    expect(
      await db
        .prepare("SELECT sort_order FROM products WHERE id=?")
        .bind(input.path.id)
        .first("sort_order"),
    ).toBe(200);
  } finally {
    await db.prepare("DROP TRIGGER secondary").run();
  }
});

test("DB-13 planning rejection preserves its error and leaves the original key usable", async () => {
  const { context, input, state } = await fixture();
  const before = await state();
  const error = new Error("Invalid reference");
  await expect(
    adapter(async () => ({ kind: "rejected", error })).execute(context, input),
  ).rejects.toBe(error);
  expect(await state()).toEqual(before);
  await adapter().execute(context, input);
  expect((await state()).records).toHaveLength(1);
});

test("a winner committed during a stale preflight takes precedence over business rejection", async () => {
  const { context, input, state } = await fixture();
  const result = await adapter(async () => {
    await adapter().execute(
      { ...context, requestId: crypto.randomUUID() },
      input,
    );
    return {
      kind: "rejected",
      error: new PreconditionFailed("VERSION_MISMATCH"),
    };
  }).execute(context, input);
  expect((await state()).records[0].response_body).toBe(result.body);
});

test.each([
  "lost acknowledgement",
  "lookup unavailable",
  "undispatched",
  "truncated",
])(
  "DB-14/15 %s reconciles from D1 or reports unknown and accepts an explicit retry",
  async (mode) => {
    const { context, input, state } = await fixture();
    const before = await state();
    let dispatched = false;
    const faulty = new Proxy(db, {
      get(target, key) {
        if (key === "batch")
          return async (batch: D1PreparedStatement[]) => {
            dispatched = true;
            if (mode !== "undispatched") await target.batch(batch);
            if (mode === "truncated") return [];
            throw new Error("private transport failure");
          };
        if (
          key === "prepare" &&
          dispatched &&
          (mode === "lookup unavailable" || mode === "truncated")
        )
          throw new Error("private lookup failure");
        return Reflect.get(target, key);
      },
    });
    const call = adapter(increment(), operation, faulty).execute(
      context,
      input,
    );
    if (mode === "lost acknowledgement") expect((await call).status).toBe(200);
    else await expect(call).rejects.toMatchObject({ message: "database" });
    expect(dispatched).toBe(true);
    const after = await state();
    if (mode === "undispatched") expect(after).toEqual(before);
    else expect(after.records).toHaveLength(1);
    const recovered = await adapter().execute(context, input);
    const final = await state();
    if (mode !== "undispatched") expect(final).toEqual(after);
    expect(final.records[0].response_body).toBe(recovered.body);
    expect(final.audits).toHaveLength(1);
    expect(final.product).toMatchObject({
      version: 2,
      stock_quantity_scaled: 1250,
    });
  },
);

test("DB-16 true no-op is guarded and replayed with no audit, timestamp or version change", async () => {
  const { context, input, state } = await fixture();
  const before = await state();
  input.body.amount = 0;
  input.body.expectedVersion = 2;
  await expect(adapter().execute(context, input)).rejects.toBeInstanceOf(
    PreconditionFailed,
  );
  expect(await state()).toEqual(before);
  input.body.expectedVersion = 1;
  const ok = await adapter().execute(context, input);
  expect(await adapter().execute(context, input)).toEqual(ok);
  const after = await state();
  expect(after.records).toHaveLength(1);
  expect(after.product).toEqual(before.product);
  expect(after.audits).toEqual([]);
});

test("DB-18 corrupt saved response denies replay and never runs the plan again", async () => {
  const { context, input, state } = await fixture();
  await adapter().execute(context, input);
  await db
    .prepare("UPDATE idempotency_records SET response_body=? WHERE key=?")
    .bind('{"token":"private"}', context.key)
    .run();
  const before = await state();
  const plan = vi.fn(increment());
  await expect(adapter(plan).execute(context, input)).rejects.toMatchObject({
    message: "contract_serialization",
  });
  expect(plan).not.toHaveBeenCalled();
  expect(await state()).toEqual(before);
});

test("DB-19 live protection, expired rollback, replacement before cleanup and a longer policy", async () => {
  const { context, input, state } = await fixture();
  const extended = adapter(increment(), {
    ...operation,
    retentionMs: 172800000,
  });
  const first = await extended.execute(context, input);
  const original = (await state()).records[0];
  expect(Number(original.expires_at) - Number(original.created_at)).toBe(
    172800000,
  );
  expect(await extended.execute(context, input)).toEqual(first);
  expect((await state()).records[0]).toEqual(original);
  await db
    .prepare(
      "UPDATE idempotency_records SET created_at=round(unixepoch('subsec')*1000)-86400000,expires_at=round(unixepoch('subsec')*1000) WHERE key=?",
    )
    .bind(context.key)
    .run();
  const expired = await state();
  await expect(extended.execute(context, input)).rejects.toBeInstanceOf(
    PreconditionFailed,
  );
  expect(await state()).toEqual(expired);
  input.body.expectedVersion = 2;
  const next = await extended.execute(context, input);
  expect(next).not.toEqual(first);
  const after = await state();
  expect(after.product).toMatchObject({
    version: 3,
    stock_quantity_scaled: 1500,
  });
  expect(after.records).toHaveLength(1);
  expect(after.records[0].response_body).toBe(next.body);
  expect(after.audits).toHaveLength(2);
});

const losses = [
  ["revoked", "DELETE FROM auth_sessions WHERE user_id=?", "UNAUTHENTICATED"],
  [
    "inactive",
    "UPDATE staff_users SET is_active=0 WHERE id=?",
    "UNAUTHENTICATED",
  ],
  ["demoted", "UPDATE staff_users SET role='user' WHERE id=?", "FORBIDDEN"],
  [
    "stale access version",
    "UPDATE staff_users SET access_version=1 WHERE id=?",
    "UNAUTHENTICATED",
  ],
  [
    "expired",
    "UPDATE auth_sessions SET created_at=100,expires_at=604800100 WHERE user_id=?",
    "SESSION_EXPIRED",
  ],
] as const;

test.each(losses)(
  "DB-21 %s cannot see live success or key existence",
  async (_name, change, code) => {
    const { context, input, state } = await fixture();
    await adapter().execute(context, input);
    const before = await state();
    await db.prepare(change).bind(context.actor.user.id).run();
    for (const amount of [250, 500]) {
      await expect(
        adapter().execute(context, {
          ...input,
          body: { ...input.body, amount },
        }),
      ).rejects.toMatchObject({ code });
    }
    expect(await state()).toEqual(before);
  },
);

test.each(losses)(
  "DB-22 %s after lookup rolls back the queued operation",
  async (_name, change, code) => {
    const { context, input, state } = await fixture();
    const before = await state();
    const plan: Plan = async (input) => {
      const prepared = await increment()(input);
      await db.prepare(change).bind(context.actor.user.id).run();
      return prepared;
    };
    await expect(adapter(plan).execute(context, input)).rejects.toMatchObject({
      code,
    });
    expect(await state()).toEqual(before);
  },
);

test("DB-23 recovery denies a revoked race loser even when the winner has committed", async () => {
  const { context, input, state } = await fixture();
  const plan: Plan = async (input) => {
    const prepared = await increment()(input);
    await adapter().execute(
      { ...context, requestId: crypto.randomUUID() },
      input,
    );
    await db
      .prepare("DELETE FROM auth_sessions WHERE id=?")
      .bind(context.actor.sessionId)
      .run();
    return prepared;
  };
  await expect(adapter(plan).execute(context, input)).rejects.toMatchObject({
    code: "UNAUTHENTICATED",
  });
  expect((await state()).audits).toHaveLength(1);
  expect((await state()).records).toHaveLength(1);
});

test("DB-25 reject unsafe plans before dispatch and bind untrusted strings as data", async () => {
  const { context, input, state } = await fixture();
  const before = await state();
  const candidate = await increment()(input);
  if (candidate.kind !== "change") throw new Error();
  const injection = "'; DELETE FROM products; --";
  const write = {
    statement: sql`UPDATE products SET description=${injection} WHERE id=${input.path.id}`,
    expectedChanges: 1,
  };
  await expect(
    adapter(async () => ({
      ...candidate,
      response: { data: { token: "private" } },
    })).execute(context, input),
  ).rejects.toMatchObject({ message: "contract_serialization" });
  expect(await state()).toEqual(before);
  await adapter(async () => ({
    ...candidate,
    writes: [...candidate.writes, write],
  })).execute(context, input);
  expect(
    await db
      .prepare("SELECT description FROM products WHERE id=?")
      .bind(input.path.id)
      .first("description"),
  ).toBe(injection);
  expect(await db.prepare("SELECT * FROM write_assertions").raw()).toEqual([]);
});

test("planning uses the fingerprinted input even if the caller later changes it", async () => {
  const { context, input, state } = await fixture();
  const call = adapter().execute(context, input);
  input.body.amount = 500;
  await call;
  expect((await state()).product).toMatchObject({
    stock_quantity_scaled: 1250,
  });
  await expect(adapter().execute(context, input)).rejects.toMatchObject({
    code: "IDEMPOTENCY_CONFLICT",
  });
});

test("DB-22 a queued batch uses D1 time when the session expired after the captured Worker time", async () => {
  const { context, input, state } = await fixture();
  const before = await state();
  const expired = Date.now() - 5000;
  // The real clock in workerd is ahead of the captured application timestamp.
  const clock = vi.spyOn(Date, "now").mockReturnValue(expired - 1000);
  try {
    const plan: Plan = async (input) => {
      const candidate = await increment()(input);
      await db
        .prepare(
          "UPDATE auth_sessions SET created_at=?,expires_at=? WHERE id=?",
        )
        .bind(expired - 604800000, expired, context.actor.sessionId)
        .run();
      return candidate;
    };
    await expect(adapter(plan).execute(context, input)).rejects.toMatchObject({
      code: "SESSION_EXPIRED",
    });
    expect(await state()).toEqual(before);
  } finally {
    clock.mockRestore();
  }
});

test("DB-22 final permission denial after the audit rolls back the entire transaction", async () => {
  const { context, input, state } = await fixture();
  const before = await state();
  await db
    .prepare(
      "CREATE TRIGGER revoke_during_batch AFTER INSERT ON audit_logs BEGIN DELETE FROM auth_sessions WHERE user_id=NEW.actor_user_id; END",
    )
    .run();
  try {
    await expect(adapter().execute(context, input)).rejects.toMatchObject({
      message: "database",
    });
    expect(await state()).toEqual(before);
    expect(
      await db
        .prepare("SELECT id FROM auth_sessions WHERE id=?")
        .bind(context.actor.sessionId)
        .first("id"),
    ).toBe(context.actor.sessionId);
  } finally {
    await db.prepare("DROP TRIGGER revoke_during_batch").run();
  }
});

test("DB-23 lost acknowledgement followed by demotion cannot disclose a committed snapshot", async () => {
  const { context, input, state } = await fixture();
  const binding = new Proxy(db, {
    get(target, key) {
      if (key === "batch")
        return async (batch: D1PreparedStatement[]) => {
          await target.batch(batch);
          await target
            .prepare("UPDATE staff_users SET role='user' WHERE id=?")
            .bind(context.actor.user.id)
            .run();
          throw new Error("acknowledgement lost");
        };
      return Reflect.get(target, key);
    },
  });
  await expect(
    adapter(increment(), operation, binding).execute(context, input),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  const committed = await state();
  expect(committed.product).toMatchObject({
    version: 2,
    stock_quantity_scaled: 1250,
  });
  expect(committed.audits).toHaveLength(1);
  expect(committed.records).toHaveLength(1);
});

test.each([
  "VERSION_MISMATCH",
  "REFERENCE_CHANGED",
  "UNIQUE_CONFLICT",
  "MEMBERSHIP_CHANGED",
] as const)(
  "DB-35 false and NULL assertions preserve the trusted reason %s",
  async (reason) => {
    const { context, input, state } = await fixture();
    const before = await state();
    const plan = await increment()(input);
    if (plan.kind !== "change") throw new Error();
    for (const condition of [sql`0`, sql`NULL`]) {
      const call = adapter(async () => ({
        ...plan,
        preconditions: [{ condition, reason }],
      })).execute(context, input);
      await expect(call).rejects.toBeInstanceOf(PreconditionFailed);
      await expect(call).rejects.toMatchObject({ reason, message: reason });
      expect(await state()).toEqual(before);
    }
    expect(await db.prepare("SELECT * FROM write_assertions").raw()).toEqual(
      [],
    );
  },
);

test.each([
  "IDEMPOTENCY_VERSION_MISMATCH",
  "private IDEMPOTENCY_REFERENCE_CHANGED",
  "CHECK constraint failed: idempotency_precondition_failed",
] as const)(
  "DB-35 unrelated trigger text or an undeclared marker fails closed (%s)",
  async (marker) => {
    const { context, input, state } = await fixture();
    const before = await state();
    await db
      .prepare(
        `CREATE TRIGGER unrelated BEFORE UPDATE ON products BEGIN SELECT RAISE(ABORT, '${marker}'); END`,
      )
      .run();
    try {
      await expect(adapter().execute(context, input)).rejects.toMatchObject({
        category: "database",
        message: "database",
      });
      expect(await state()).toEqual(before);
    } finally {
      await db.prepare("DROP TRIGGER unrelated").run();
    }
  },
);

test("DB-35 an unexpected unique constraint is not a declared uniqueness conflict", async () => {
  const { context, input, state } = await fixture();
  const before = await state();
  const plan = await increment()(input);
  if (plan.kind !== "change") throw new Error();
  await expect(
    adapter(async () => ({
      ...plan,
      preconditions: [
        ...plan.preconditions,
        { condition: sql`1`, reason: "UNIQUE_CONFLICT" },
      ],
      writes: [
        ...plan.writes,
        {
          statement: sql`INSERT INTO products SELECT * FROM products WHERE id=${input.path.id}`,
          expectedChanges: 1,
        },
      ],
    })).execute(context, input),
  ).rejects.toMatchObject({ category: "database" });
  expect(await state()).toEqual(before);
});

test("DB-36 a different winner beats a typed rejection on reconciliation", async () => {
  const { context, input, state } = await fixture();
  const plan: Plan = async () => {
    await adapter().execute(context, {
      ...input,
      body: { ...input.body, amount: 100 },
    });
    return {
      kind: "rejected",
      error: new PreconditionFailed("VERSION_MISMATCH"),
    };
  };
  await expect(adapter(plan).execute(context, input)).rejects.toMatchObject({
    code: "IDEMPOTENCY_CONFLICT",
  });
  const saved = await state();
  expect(saved.product).toMatchObject({
    version: 2,
    stock_quantity_scaled: 1100,
  });
  expect(saved.records).toHaveLength(1);
  expect(saved.audits).toHaveLength(1);
});
