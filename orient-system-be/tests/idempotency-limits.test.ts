import { sql, type SQL } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import {
  createD1Write,
  type WritePlan,
} from "../apps/api/src/modules/idempotency/index.ts";
import { db } from "./harness.ts";
import {
  adapter,
  fixture,
  increment,
  operation,
} from "./idempotency-fixture.ts";

async function guardedFixture() {
  const { context, input, state } = await fixture();
  const plan = await increment()(input);
  if (plan.kind !== "change") throw new Error();
  const before = await state();
  // Keep both primary lookups real, but prove that invalid plans never dispatch.
  const dispatch = vi.fn(() => {
    throw new Error("unexpected dispatch");
  });
  const binding = new Proxy(db, {
    get(target, key) {
      return key === "batch" ? dispatch : Reflect.get(target, key);
    },
  });
  async function reject(candidate: WritePlan, label: string) {
    await expect(
      adapter(async () => candidate, operation, binding).execute(
        context,
        input,
      ),
      label,
    ).rejects.toMatchObject({ category: "database" });
    expect(dispatch, label).not.toHaveBeenCalled();
    expect(await state()).toEqual(before);
  }
  return { context, input, state, plan, reject };
}

test("DB-32 validate every expected row count and the aggregate before dispatch", async () => {
  const { plan, reject } = await guardedFixture();
  const step = (expectedChanges: number) => ({
    ...plan.writes[0],
    expectedChanges,
  });
  for (const invalid of [
    -1,
    0.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    10_001,
  ])
    await reject(
      { ...plan, writes: [...plan.writes, step(invalid)] },
      String(invalid),
    );
  await reject(
    { ...plan, writes: [step(10_000), step(10_000), step(1)] },
    "aggregate",
  );
  await reject(
    { ...plan, writes: [step(0)] },
    "all zero is not a guarded noop",
  );
  await reject({ ...plan, writes: [] as never }, "missing writes");
  await reject(
    { ...plan, preconditions: [] as never },
    "missing preconditions",
  );
  await reject(
    { ...plan, postconditions: [] as never },
    "missing postconditions",
  );
  await reject(
    {
      ...plan,
      preconditions: [
        { condition: sql`1`, reason: "client-selected" as never },
      ],
    },
    "unknown reason",
  );
});

test("DB-33 enforce statement and aggregate budgets on compiled SQL including internal bindings", async () => {
  const { plan, reject } = await guardedFixture();
  const cases: [string, SQL, number][] = [
    ["single UTF-8 string", sql`length(${"界".repeat(22_000)})>0`, 1],
    ["single oversized string", sql`length(${"a".repeat(65_537)})>0`, 1],
    [
      "statement string bytes",
      sql`1 IN ${Array(3).fill("a".repeat(50_000))}`,
      1,
    ],
    ["nonfinite binding", sql`${Infinity}>0`, 1],
    [
      "statement bindings with assertion marker",
      sql`1 IN ${Array(100).fill(1)}`,
      1,
    ],
    ["statement UTF-8 SQL", sql.raw("1 /*" + "界".repeat(5400) + "*/"), 1],
    ["aggregate SQL bytes", sql.raw("1 /*" + "a".repeat(15_000) + "*/"), 9],
    [
      "aggregate bindings with internal SQL",
      sql`1 IN ${Array(99).fill(1)}`,
      10,
    ],
    [
      "aggregate string bytes with internal SQL",
      sql`length(${"x".repeat(65_536)})>0`,
      8,
    ],
    ["oversized list", sql`1`, 65],
  ];
  for (const [label, condition, count] of cases)
    await reject(
      {
        ...plan,
        postconditions: [condition, ...Array<SQL>(count - 1).fill(condition)],
      },
      label,
    );
});

test("DB-33 exactly 64 statements fit including all generated SQL, 65 do not", async () => {
  const { plan, reject, context, input, state } = await guardedFixture();
  // Six internal statements, one precondition, two DML/count pairs and 53 final checks.
  const boundary: WritePlan = {
    ...plan,
    postconditions: [plan.postconditions[0], ...Array<SQL>(52).fill(sql`1`)],
  };
  await reject(
    { ...boundary, postconditions: [...boundary.postconditions, sql`1`] },
    "65 statements",
  );
  await adapter(async () => boundary).execute(context, input);
  expect((await state()).records).toHaveLength(1);
});

test("DB-34 two set inserts of 10,000 rows fit one batch at the aggregate ceiling", async () => {
  const { context } = await fixture();
  const id = crypto.randomUUID();
  const input = { path: { categoryId: id }, query: {}, body: null };
  await db
    .prepare(
      "INSERT INTO categories(id,name,normalized_name,sort_order,created_at,last_updated_at) VALUES (?,?,?,100,100,100)",
    )
    .bind(id, id, id)
    .run();
  const writer = createD1Write(
    db,
    {
      name: "test.set.create.v1",
      method: "POST",
      roles: ["admin"],
      status: 204,
    },
    async () => ({
      kind: "change",
      preconditions: [
        {
          reason: "REFERENCE_CHANGED",
          condition: sql`EXISTS(SELECT 1 FROM categories WHERE id=${id} AND deleted_at IS NULL)`,
        },
      ],
      writes: [
        {
          statement: sql`WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<10000)
        INSERT INTO products(id,name,normalized_name,category_id,sort_order,created_at,last_updated_at)
        SELECT substr(${id},1,24)||printf('%012d',i),'Tea','tea',${id},i,100,100 FROM seq`,
          expectedChanges: 10_000,
        },
        {
          statement: sql`INSERT INTO product_inventory SELECT id,1,'kg',1000,NULL FROM products
          WHERE category_id=${id} AND deleted_at IS NULL`,
          expectedChanges: 10_000,
        },
      ],
      postconditions: [
        sql`(SELECT count(*) FROM products JOIN product_inventory ON id=product_id
      WHERE category_id=${id} AND deleted_at IS NULL AND stock_quantity_scaled=1000)=10000`,
      ],
      response: null,
      audit: { action: "test.set.create", resourceId: id },
    }),
  );
  expect(await writer.execute(context, input)).toEqual({
    status: 204,
    body: null,
  });
  expect(
    await db
      .prepare(
        "SELECT count(*) AS n FROM products JOIN product_inventory ON id=product_id WHERE category_id=?",
      )
      .bind(id)
      .first("n"),
  ).toBe(10_000);
  expect(
    await db
      .prepare("SELECT count(*) AS n FROM audit_logs WHERE resource_id=?")
      .bind(id)
      .first("n"),
  ).toBe(1);
  expect(
    await db
      .prepare("SELECT count(*) AS n FROM idempotency_records WHERE key=?")
      .bind(context.key)
      .first("n"),
  ).toBe(1);
});
