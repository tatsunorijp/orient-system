import { sql } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { expect, onTestFinished, test } from "vitest";
import {
  createD1Write,
  type Operation,
  type WritePlan,
} from "../apps/api/src/modules/idempotency/index.ts";
import { categoryResponse } from "../packages/contracts/catalog.ts";
import { db } from "./harness.ts";
import { fixture } from "./idempotency-fixture.ts";

const remove = {
  name: "test.category.delete.v1",
  method: "DELETE",
  roles: ["owner", "admin"],
  status: 204,
} as const satisfies Operation;

type Deletion = {
  path: { id: string };
  query: { expectedVersion: number };
  body: null;
};
type Change = Extract<WritePlan, { kind: "change" }>;

async function category(size: number) {
  const { context, id: outside } = await fixture();
  const id = crypto.randomUUID(),
    historical = crypto.randomUUID();
  const active = Array.from({ length: size }, () => crypto.randomUUID());
  const menu = () =>
    db
      .prepare(
        "SELECT order_version,last_updated_at FROM menu_order WHERE id=1",
      )
      .first<{ order_version: number; last_updated_at: number }>();
  const original = (await menu())!;
  onTestFinished(async () => {
    await db
      .prepare(
        "UPDATE menu_order SET order_version=?,last_updated_at=? WHERE id=1",
      )
      .bind(original.order_version, original.last_updated_at)
      .run();
  });
  await db.batch([
    db
      .prepare(
        "INSERT INTO categories(id,name,normalized_name,sort_order,created_at,last_updated_at) VALUES (?,?,?,100,100,100)",
      )
      .bind(id, id, id),
    db
      .prepare(
        `INSERT INTO products(id,name,normalized_name,category_id,sort_order,created_at,last_updated_at,sale_price)
      SELECT value,'Tea','tea',?,100*(key+1),100,100,500 FROM json_each(?)`,
      )
      .bind(id, JSON.stringify(active)),
    db
      .prepare(
        "INSERT INTO product_menu SELECT id,1,1 FROM products WHERE category_id=? AND sort_order%200=0",
      )
      .bind(id),
    db
      .prepare(
        `INSERT INTO products(id,name,normalized_name,category_id,sort_order,created_at,last_updated_at,deleted_at,version)
      VALUES (?,'History','history',?,100,100,200,200,2)`,
      )
      .bind(historical, id),
  ]);
  const state = async () => ({
    category: await db
      .prepare("SELECT * FROM categories WHERE id=?")
      .bind(id)
      .first(),
    products: (
      await db
        .prepare(
          `SELECT id,category_id,version,sort_order,last_updated_at,deleted_at FROM products
      WHERE id IN (SELECT value FROM json_each(?)) ORDER BY sort_order,id`,
        )
        .bind(JSON.stringify([...active, outside, historical]))
        .all()
    ).results,
    menu: await menu(),
    audit: (
      await db
        .prepare("SELECT * FROM audit_logs WHERE resource_id=?")
        .bind(id)
        .all()
    ).results,
    records: (
      await db
        .prepare("SELECT * FROM idempotency_records WHERE key=?")
        .bind(context.key)
        .all()
    ).results,
  });
  const input: Deletion = {
    path: { id },
    query: { expectedVersion: 1 },
    body: null,
  };
  return { id, context, active, historical, outside, input, state };
}

// Test-only BE-03 example. A compact ordered tuple list proves identity, version
// and position even for swaps that preserve both cardinality and menu revision.
async function deletion({
  path: { id },
  query: { expectedVersion },
}: Deletion): Promise<Change> {
  const members = await db
    .prepare(
      `SELECT id,version,sort_order FROM products
    WHERE category_id=? AND deleted_at IS NULL ORDER BY sort_order,id`,
    )
    .bind(id)
    .raw();
  const expected = JSON.stringify(members);
  const { revision, tail } = (await db
    .prepare(
      `SELECT order_version AS revision,
    (SELECT coalesce(max(sort_order),0) FROM products WHERE category_id IS NULL AND deleted_at IS NULL) AS tail
    FROM menu_order WHERE id=1`,
    )
    .first<{ revision: number; tail: number }>())!;
  const updated = Date.now(),
    offset = tail + 100;
  const linked = sql`category_id=${id} AND deleted_at IS NULL`;
  return {
    kind: "change",
    response: null,
    audit: { action: "test.category.delete", resourceId: id },
    preconditions: [
      {
        reason: "VERSION_MISMATCH",
        condition: sql`EXISTS(SELECT 1 FROM categories
        WHERE id=${id} AND version=${expectedVersion} AND deleted_at IS NULL)`,
      },
      {
        reason: "MEMBERSHIP_CHANGED",
        condition: sql`(SELECT json_group_array(json_array(id,version,sort_order) ORDER BY sort_order,id)
        FROM products WHERE ${linked})=${expected}`,
      },
      {
        reason: "VERSION_MISMATCH",
        condition: sql`EXISTS(SELECT 1 FROM menu_order WHERE id=1 AND order_version=${revision})
        AND (SELECT coalesce(max(sort_order),0) FROM products WHERE category_id IS NULL AND deleted_at IS NULL)=${tail}`,
      },
    ],
    writes: [
      {
        statement: sql`UPDATE products SET category_id=NULL, version=version+1,
          last_updated_at=${updated},sort_order=sort_order+${offset}
          WHERE ${linked} AND version<${Number.MAX_SAFE_INTEGER} AND sort_order<=${Number.MAX_SAFE_INTEGER - offset}`,
        expectedChanges: members.length,
      },
      {
        statement: sql`UPDATE categories SET deleted_at=${updated},last_updated_at=${updated},version=version+1
          WHERE id=${id} AND deleted_at IS NULL AND version=${expectedVersion} AND version<${Number.MAX_SAFE_INTEGER}`,
        expectedChanges: 1,
      },
      {
        statement: sql`UPDATE menu_order SET order_version=order_version+1,last_updated_at=${updated}
          WHERE id=1 AND order_version=${revision} AND order_version<${Number.MAX_SAFE_INTEGER}`,
        expectedChanges: 1,
      },
    ],
    postconditions: [
      sql`NOT EXISTS(SELECT 1 FROM products WHERE ${linked})`,
      sql`NOT EXISTS(SELECT 1 FROM json_each(${expected}) m WHERE NOT EXISTS(
        SELECT 1 FROM products WHERE id=(m.value ->> 0) AND version=(m.value ->> 1)+1
          AND sort_order=(m.value ->> 2)+${offset} AND last_updated_at=${updated}
          AND category_id IS NULL AND deleted_at IS NULL))`,
      sql`EXISTS(SELECT 1 FROM categories WHERE id=${id} AND version=${expectedVersion + 1}
        AND deleted_at=${updated} AND last_updated_at=${updated})`,
      sql`EXISTS(SELECT 1 FROM menu_order WHERE id=1 AND order_version=${revision + 1} AND last_updated_at=${updated})`,
    ],
  };
}

test.each([0, 3, 128])(
  "DB-26 category deletion unlinks %i active products in one set and preserves history",
  async (size) => {
    const { input, context, id, state, active, historical, outside } =
      await category(size);
    const before = await state();
    const writer = createD1Write<Deletion>(db, remove, deletion);
    const result = await writer.execute(context, input);
    expect(result).toEqual({ status: 204, body: null });
    const after = await state();
    const updated = after.category!.deleted_at;
    expect(updated).toBeGreaterThan(200);
    expect(after.category).toMatchObject({
      version: 2,
      last_updated_at: updated,
    });
    expect(after.menu).toEqual({
      order_version: before.menu!.order_version + 1,
      last_updated_at: updated,
    });
    for (const other of [historical, outside])
      expect(after.products.find((p) => p.id === other)).toEqual(
        before.products.find((p) => p.id === other),
      );
    const moved = after.products.filter(
      (p) => p.id !== historical && p.id !== outside,
    );
    expect(moved.map((p) => p.id)).toEqual(active);
    for (const row of moved) {
      expect(row).toMatchObject({
        category_id: null,
        version: 2,
        last_updated_at: updated,
        deleted_at: null,
      });
      expect(row.sort_order).toBeGreaterThan(100);
    }
    expect(after.audit).toEqual([
      expect.objectContaining({
        action: "test.category.delete",
        resource_id: id,
        actor_user_id: context.actor.user.id,
      }),
    ]);
    expect(after.records).toEqual([
      expect.objectContaining({
        operation: remove.name,
        response_status: 204,
        response_body: null,
      }),
    ]);
    expect(await writer.execute(context, input)).toEqual(result);
    expect(await state()).toEqual(after);
  },
);

test("DB-26 membership assertion and set update search products_by_category", async () => {
  const { input } = await category(2);
  const plan = await deletion(input);
  const dialect = new SQLiteSyncDialect();
  for (const query of [
    sql`SELECT ${plan.preconditions[1].condition}`,
    plan.writes[0].statement,
  ]) {
    const { sql: text, params } = dialect.sqlToQuery(query);
    const rows = await db
      .prepare("EXPLAIN QUERY PLAN " + text)
      .bind(...params)
      .raw();
    expect(JSON.stringify(rows)).toMatch(
      /SEARCH products USING (?:COVERING )?INDEX products_by_category/,
    );
  }
});

test.each(["join", "equal-count swap", "member version"])(
  "DB-27 reject a concurrent %s without touching the new state",
  async (mode) => {
    const { input, context, id, state, active, outside } = await category(3);
    const plan = await deletion(input);
    if (mode === "member version")
      await db
        .prepare("UPDATE products SET version=version+1 WHERE id=?")
        .bind(active[0])
        .run();
    else {
      await db
        .prepare("UPDATE products SET category_id=? WHERE id=?")
        .bind(id, outside)
        .run();
      if (mode === "equal-count swap")
        await db
          .prepare("UPDATE products SET category_id=NULL WHERE id=?")
          .bind(active[0])
          .run();
    }
    const changed = await state();
    expect(
      changed.products.filter(
        (p) => p.category_id === id && p.deleted_at === null,
      ),
    ).toHaveLength(mode === "join" ? 4 : 3);
    await expect(
      createD1Write<Deletion>(db, remove, async () => plan).execute(
        context,
        input,
      ),
    ).rejects.toMatchObject({ reason: "MEMBERSHIP_CHANGED" });
    expect(await state()).toEqual(changed);
  },
);

test.each([0, 1, 4])(
  "DB-28 three direct changes cannot satisfy an expectation of %i",
  async (expectedChanges) => {
    const { input, context, state } = await category(3);
    const before = await state();
    const plan = await deletion(input);
    plan.writes[0].expectedChanges = expectedChanges;
    await expect(
      createD1Write<Deletion>(db, remove, async () => plan).execute(
        context,
        input,
      ),
    ).rejects.toMatchObject({ reason: "AFFECTED_ROWS_MISMATCH" });
    expect(await state()).toEqual(before);
  },
);

test("DB-28 a late completion failure undoes the entire category deletion and audit", async () => {
  const { context, input, state } = await category(128);
  const before = await state();
  await db
    .prepare(
      "CREATE TRIGGER skip_completion BEFORE INSERT ON idempotency_records BEGIN SELECT RAISE(IGNORE); END",
    )
    .run();
  onTestFinished(async () => {
    await db.prepare("DROP TRIGGER skip_completion").run();
  });
  await expect(
    createD1Write<Deletion>(db, remove, deletion).execute(context, input),
  ).rejects.toMatchObject({ category: "database" });
  expect(await state()).toEqual(before);
});

const edit = {
  ...remove,
  name: "test.category.edit.v1",
  method: "PATCH",
  status: 200,
  accepts: (value: unknown) => categoryResponse.safeParse(value).success,
} as const satisfies Operation;

type Edit = {
  path: { id: string };
  query: object;
  body: { description: string; expectedVersion: number };
};
function editInput(id: string): Edit {
  return {
    path: { id },
    query: {},
    body: { description: "Lunch", expectedVersion: 1 },
  };
}

// Exercise the real CategoryDTO, including its derived count of active products.
async function describeCategory(
  { path: { id }, body: { description, expectedVersion } }: Edit,
  mispredict = false,
): Promise<Change> {
  const row = (await db
    .prepare(
      `SELECT name,description,sort_order,created_at,last_updated_at,
    (SELECT count(*) FROM products WHERE category_id=? AND deleted_at IS NULL) AS productCount
    FROM categories WHERE id=? AND deleted_at IS NULL`,
    )
    .bind(id, id)
    .first<{
      name: string;
      description: string | null;
      sort_order: number;
      created_at: number;
      last_updated_at: number;
      productCount: number;
    }>())!;
  const updated = Date.now();
  const data = {
    id,
    name: row.name,
    description,
    sortOrder: row.sort_order,
    version: expectedVersion + 1,
    createdAt: new Date(row.created_at).toISOString(),
    lastUpdatedAt: new Date(updated).toISOString(),
    productCount: row.productCount + Number(mispredict),
  };
  const count = sql`(SELECT count(*) FROM products WHERE category_id=${id} AND deleted_at IS NULL)`;
  const unchanged = sql`id=${id} AND deleted_at IS NULL AND name=${row.name}
    AND sort_order=${row.sort_order} AND created_at=${row.created_at}`;
  return {
    kind: "change",
    response: { data },
    audit: { action: "test.category.edit", resourceId: id },
    preconditions: [
      {
        reason: "VERSION_MISMATCH",
        condition: sql`EXISTS(SELECT 1 FROM categories WHERE ${unchanged}
        AND version=${expectedVersion} AND description IS ${row.description} AND last_updated_at=${row.last_updated_at})`,
      },
      {
        reason: "MEMBERSHIP_CHANGED",
        condition: sql`${count}=${row.productCount}`,
      },
    ],
    writes: [
      {
        statement: sql`UPDATE categories SET description=${description},version=version+1,last_updated_at=${updated}
        WHERE id=${id} AND version=${expectedVersion} AND deleted_at IS NULL AND description IS NOT ${description}`,
        expectedChanges: 1,
      },
    ],
    postconditions: [
      sql`EXISTS(SELECT 1 FROM categories WHERE ${unchanged} AND version=${data.version}
        AND description=${data.description} AND last_updated_at=${updated})`,
      sql`${count}=${data.productCount}`,
    ],
  };
}

test("DB-29 a fresh category version cannot authorize a stale productCount", async () => {
  const { id, context, state, outside } = await category(2);
  const input = editInput(id);
  const plan = await describeCategory(input);
  await db
    .prepare("UPDATE products SET category_id=? WHERE id=?")
    .bind(id, outside)
    .run();
  const changed = await state();
  await expect(
    createD1Write<Edit>(db, edit, async () => plan).execute(context, input),
  ).rejects.toMatchObject({ reason: "MEMBERSHIP_CHANGED" });
  expect(await state()).toEqual(changed);
});

test.each([
  "category trigger",
  "audit trigger",
  "wrong prediction",
  "NULL",
  "false",
])("DB-30 rollback after successful writes on %s", async (mode) => {
  const { id, context, state } = await category(2);
  const input = editInput(id);
  const before = await state();
  const plan = await describeCategory(input, mode === "wrong prediction");
  if (mode === "NULL" || mode === "false")
    plan.postconditions = [
      ...plan.postconditions,
      mode === "NULL" ? sql`NULL` : sql`0`,
    ];
  if (mode === "category trigger" || mode === "audit trigger") {
    const trigger =
      mode === "category trigger"
        ? "AFTER UPDATE OF description ON categories BEGIN UPDATE categories SET sort_order=200 WHERE id=NEW.id; END"
        : "AFTER INSERT ON audit_logs BEGIN UPDATE products SET category_id=NULL WHERE category_id=NEW.resource_id AND deleted_at IS NULL; END";
    await db.prepare("CREATE TRIGGER alter_projection " + trigger).run();
    onTestFinished(async () => {
      await db.prepare("DROP TRIGGER alter_projection").run();
    });
  }
  await expect(
    createD1Write<Edit>(db, edit, async () => plan).execute(context, input),
  ).rejects.toMatchObject({ category: "database" });
  expect(await state()).toEqual(before);
  expect(await db.prepare("SELECT * FROM write_assertions").raw()).toEqual([]);
});

test("DB-31 replay preserves the original CategoryDTO bytes after membership changes", async () => {
  const { id, context, state, outside } = await category(3);
  const input = editInput(id);
  const writer = createD1Write<Edit>(db, edit, describeCategory);
  const original = await writer.execute(context, input);
  expect(categoryResponse.parse(JSON.parse(original.body!)).data).toMatchObject(
    { id, version: 2, description: "Lunch", productCount: 3 },
  );
  await db
    .prepare("UPDATE products SET category_id=? WHERE id=?")
    .bind(id, outside)
    .run();
  const changed = await state();
  expect(changed.records).toEqual([
    expect.objectContaining({ response_body: original.body }),
  ]);
  expect(await writer.execute(context, input)).toEqual(original);
  expect(await state()).toEqual(changed);
});
