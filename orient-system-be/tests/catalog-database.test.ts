import { readFileSync, readdirSync } from "node:fs";
import { beforeAll, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/d1";
import { getTableConfig, SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import * as schema from "../packages/database/schema.ts";
import { db, migrate, server } from "./harness.ts";
import type { Bindings } from "../apps/api/src/env.ts";
import { maxScaledStock, normalizedName } from "../packages/catalog/values.ts";

const { categories, products, productInventory, productMenu } = schema;

const dir = "packages/database/migrations";
const sqlFiles = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const startedAt = Date.now();
const catalogTables = [
  "categories",
  "products",
  "media_assets",
  "product_menu",
  "product_inventory",
];
const profile = crypto.randomUUID();

const read = (file: string) =>
  JSON.parse(readFileSync(dir + "/meta/" + file + ".json", "utf8"));

test("Drizzle history is linked and the catalog leaves the access snapshot intact", () => {
  const { entries } = read("_journal");
  expect(entries.map((e: { tag: string }) => e.tag + ".sql")).toEqual(sqlFiles);
  const snapshots = sqlFiles.map((file, i) => {
    expect(entries[i].idx).toBe(i);
    return read(file.slice(0, 4) + "_snapshot");
  });
  for (let i = 1; i < snapshots.length; i++)
    expect(snapshots[i].prevId).toBe(snapshots[i - 1].id);
  expect(snapshots[2].tables).toMatchObject(snapshots[1].tables);
  expect(snapshots[3].tables).toEqual(snapshots[2].tables);
});

test("Drizzle checks, foreign keys and indexes match the latest migration snapshot", () => {
  const dialect = new SQLiteSyncDialect();
  const { tables } = read(sqlFiles.at(-1)!.slice(0, 4) + "_snapshot");
  for (const table of Object.values(schema)) {
    const config = getTableConfig(table);
    const stored = tables[config.name];
    expect(Object.keys(stored.columns)).toEqual(
      config.columns.map((c) => c.name),
    );
    const checks = Object.fromEntries(
      config.checks.map(({ name, value }) => {
        const query = dialect.sqlToQuery(value);
        expect(query.params).toEqual([]);
        return [name, { name, value: query.sql }];
      }),
    );
    expect(stored.checkConstraints).toEqual(checks);
    for (const key of config.foreignKeys) {
      expect(stored.foreignKeys[key.getName()]).toMatchObject({
        onDelete: key.onDelete,
        columnsFrom: key.reference().columns.map((c) => c.name),
      });
    }
    for (const { config: index } of config.indexes) {
      expect(stored.indexes[index.name]).toMatchObject({
        isUnique: index.unique,
        columns: index.columns.map((c) =>
          "name" in c ? c.name : dialect.sqlToQuery(c).sql,
        ),
      });
      expect(stored.indexes[index.name].where).toBe(
        index.where && dialect.sqlToQuery(index.where).sql,
      );
    }
  }
});

// Inspect the fresh database before any test creates fixtures.
beforeAll(async () => {
  for (const table of catalogTables)
    expect(
      await db.prepare(`SELECT count(*) FROM ${table}`).first("count(*)"),
    ).toBe(0);
});

test("Wrangler initializes the singleton and a second run preserves its revision", async () => {
  const menu = () => db.prepare("SELECT * FROM menu_order").all();
  const { results } = await menu();
  expect(results).toEqual([
    { id: 1, order_version: 1, last_updated_at: expect.any(Number) },
  ]);
  expect(results[0].last_updated_at).toBeGreaterThanOrEqual(startedAt);
  expect(results[0].last_updated_at).toBeLessThanOrEqual(Date.now());
  await db.prepare("UPDATE menu_order SET order_version=2").run();
  await server.getWorker<Bindings>().applyD1Migrations("DB");
  expect((await menu()).results).toEqual([{ ...results[0], order_version: 2 }]);
  expect(
    (
      await db.prepare("SELECT name FROM d1_migrations ORDER BY name").raw()
    ).flat(),
  ).toEqual(sqlFiles);
  for (const sql of [
    "INSERT INTO menu_order VALUES (2,1,100)",
    "INSERT INTO menu_order VALUES (1,1,100)",
    "UPDATE menu_order SET order_version=0",
    "UPDATE menu_order SET order_version=9007199254740992",
    "UPDATE menu_order SET order_version=1.5",
    "UPDATE menu_order SET last_updated_at='bad'",
    "DELETE FROM menu_order",
  ])
    await expect(db.prepare(sql).run()).rejects.toThrow(
      /constraint|MENU_ORDER_REQUIRED/i,
    );
});

async function staffFixture(database: D1Database) {
  await database.batch([
    database.prepare(
      "INSERT INTO auth_users (id,name,email,created_at,updated_at) VALUES ('subject','Alex','alex@example.com',100,100)",
    ),
    database
      .prepare(
        "INSERT INTO staff_users (id,auth_subject,name,role,created_at,updated_at) VALUES (?,'subject','Alex','owner',100,100)",
      )
      .bind(profile),
  ]);
}

test("an access-only installation keeps its data and triggers on upgrade", async () => {
  const other = (await server.getWorker<Bindings>("other").getEnv()).DB;
  await migrate(other, 0, 2);
  await staffFixture(other);
  await other.batch([
    other.prepare(
      "INSERT INTO auth_sessions (id,user_id,token,expires_at,access_version,created_at,updated_at) VALUES ('session','subject','fictional',604800200,0,200,200)",
    ),
    other
      .prepare(
        "INSERT INTO audit_logs (id,action,resource_id,request_id,created_at) VALUES ('event','operator.create',?,'request',100)",
      )
      .bind(profile),
  ]);
  const state = async () =>
    Promise.all([
      ...["auth_users", "staff_users", "auth_sessions", "audit_logs"].map(
        (table) => other.prepare(`SELECT * FROM ${table}`).raw(),
      ),
      other
        .prepare(
          "SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name IN ('auth_accounts','auth_sessions','staff_users') ORDER BY name",
        )
        .raw(),
    ]);
  const before = await state();
  expect(before.map((rows) => rows.length)).toEqual([1, 1, 1, 1, 7]);
  await migrate(other, 2);
  expect(await state()).toEqual(before);
  expect(
    await other
      .prepare("SELECT order_version FROM menu_order")
      .first("order_version"),
  ).toBe(1);
  await expect(
    other.prepare("UPDATE staff_users SET role='user'").run(),
  ).rejects.toThrow("LAST_OWNER");
  await other.prepare("UPDATE staff_users SET name='Sam'").run();
  expect(await other.prepare("SELECT name FROM auth_users").first("name")).toBe(
    "Sam",
  );
  expect(await other.prepare("PRAGMA foreign_key_check").raw()).toEqual([]);
});

const row = (name: string) => ({
  id: crypto.randomUUID(),
  name,
  normalizedName: normalizedName(name),
  sortOrder: 100,
  createdAt: new Date(100),
  lastUpdatedAt: new Date(100),
});

test("active category keys are unique, deleted names reusable and product names repeatable", async () => {
  const sql = drizzle(db);
  const first = row("Café"),
    second = row("CAFE\u0301");
  await sql.insert(categories).values(first);
  await expect(sql.insert(categories).values(second).run()).rejects.toThrow();
  await db
    .prepare(
      "UPDATE categories SET deleted_at=200,last_updated_at=200,version=2 WHERE id=?",
    )
    .bind(first.id)
    .run();
  await sql.insert(categories).values(second);
  const product = row("Soup");
  await sql.insert(products).values([
    {
      ...product,
      categoryId: second.id,
      salePrice: 0,
      purchasePrice: Number.MAX_SAFE_INTEGER,
    },
    row("Soup"),
  ]);
  expect(
    await db
      .prepare(
        "SELECT category_id, sale_price, purchase_price, version FROM products WHERE name='Soup' ORDER BY category_id",
      )
      .raw(),
  ).toEqual([
    [null, null, null, 1],
    [second.id, 0, Number.MAX_SAFE_INTEGER, 1],
  ]);
  await expect(
    db.prepare("DELETE FROM categories WHERE id=?").bind(second.id).run(),
  ).rejects.toThrow(/FOREIGN KEY/);
});

async function invalidUpdates(table: string, changes: string[], id?: string) {
  for (const change of changes) {
    const update = `UPDATE ${table} SET ${change}`;
    const statement = id
      ? db.prepare(update + " WHERE id=?").bind(id)
      : db.prepare(update);
    await expect(statement.run(), change).rejects.toThrow(/constraint/i);
  }
}

test("raw entity writes enforce storage class, price ranges, timestamps and image pairs", async () => {
  const sql = drizzle(db);
  const product = row("Rice"),
    category = row("Lunch");
  await sql.insert(products).values(product);
  await sql.insert(categories).values(category);
  for (const [table, id] of [
    ["categories", category.id],
    ["products", product.id],
  ]) {
    await invalidUpdates(
      table,
      [
        "name='  '",
        "name=' padded'",
        "version=0",
        "version=1.1",
        "version=9007199254740992",
        "sort_order=-1",
        "sort_order=1.5",
        "sort_order='bad'",
        "sort_order=9007199254740992",
        "created_at=-1",
        "created_at=1.2",
        "last_updated_at=99",
        "last_updated_at=101,version=1",
        "version=2,last_updated_at=253402300800000",
        "deleted_at=99",
        "deleted_at=101,last_updated_at=100",
        "deleted_at='bad'",
      ],
      id,
    );
  }
  await invalidUpdates(
    "products",
    [
      "category_id='missing'",
      "image_url='https://example.com/file'",
      "image_key='missing',image_url='https://example.com/file'",
      ...["sale_price", "purchase_price"].flatMap((field) =>
        ["-1", "0.1", "'free'", "9007199254740992"].map(
          (value) => field + "=" + value,
        ),
      ),
    ],
    product.id,
  );
});

test("one independent configuration per product with exact stock, valid flags and restrictive references", async () => {
  const sql = drizzle(db);
  const item = { ...row("Tea"), salePrice: 0 };
  await sql.insert(products).values(item);
  const menu = { productId: item.id, isEnabled: true };
  const stock = {
    productId: item.id,
    isEnabled: false,
    unit: "kg" as const,
    stockQuantityScaled: 1001,
    minimumStockScaled: maxScaledStock,
  };
  await sql.insert(productMenu).values(menu);
  await sql.insert(productInventory).values(stock);
  expect(await sql.select().from(productMenu)).toEqual([
    { ...menu, isAvailable: true },
  ]);
  expect(await sql.select().from(productInventory)).toEqual([stock]);
  await expect(
    sql.insert(productInventory).values(stock).run(),
  ).rejects.toThrow();
  await expect(sql.insert(productMenu).values(menu).run()).rejects.toThrow();
  await expect(
    db.prepare("DELETE FROM products WHERE id=?").bind(item.id).run(),
  ).rejects.toThrow(/FOREIGN KEY/);
  for (const table of ["product_menu", "product_inventory"]) {
    await invalidUpdates(table, [
      "is_enabled=2",
      "is_enabled=0.5",
      "product_id='missing'",
    ]);
  }
  await invalidUpdates("product_menu", [
    "is_available=-1",
    "is_available='true'",
  ]);
  await invalidUpdates("product_inventory", [
    "unit='box'",
    "unit='unit'",
    "unit='pair',stock_quantity_scaled=1000,minimum_stock_scaled=1",
    "stock_quantity_scaled=NULL",
    ...["stock_quantity_scaled", "minimum_stock_scaled"].flatMap((field) =>
      ["-1", "1.1", "'bad'", String(maxScaledStock + 1)].map(
        (value) => field + "=" + value,
      ),
    ),
  ]);
  await db
    .prepare(
      "UPDATE product_inventory SET unit='pair',stock_quantity_scaled=0,minimum_stock_scaled=NULL",
    )
    .run();
});

test("media uses a staff profile and deletion cannot cascade through historical references", async () => {
  await staffFixture(db);
  await db
    .prepare(
      "INSERT INTO media_assets VALUES ('asset','image/png',2097152,?,100)",
    )
    .bind(profile)
    .run();
  await invalidUpdates("media_assets", [
    "created_by_user_id='subject'",
    "key='../file'",
    "content_type='image/gif'",
    "size_bytes=0",
    "size_bytes=2097153",
    "size_bytes=1.5",
    "created_at=-1",
  ]);
  await drizzle(db)
    .insert(products)
    .values({
      ...row("Milk"),
      imageKey: "asset",
      imageUrl: "https://example.com/asset",
      deletedAt: new Date(200),
      lastUpdatedAt: new Date(200),
      version: 2,
    });
  await expect(
    db
      .prepare("UPDATE products SET image_url=NULL WHERE image_key='asset'")
      .run(),
  ).rejects.toThrow(/paired_image/);
  for (const table of ["staff_users", "media_assets"])
    await expect(db.prepare(`DELETE FROM ${table}`).run()).rejects.toThrow(
      /FOREIGN KEY/,
    );
});
