import { readFileSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";
import { getTableConfig, SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { checkMigrations } from "../infrastructure/scripts/target.ts";
import * as schema from "../packages/database/schema.ts";
import { db, migrate, server } from "./harness.ts";
import type { Bindings } from "../apps/api/src/env.ts";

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
  expect(snapshots[4].tables).toEqual(snapshots[3].tables);
  const { idempotency_records, write_assertions, ...prior } =
    snapshots[5].tables;
  expect(prior).toEqual(snapshots[4].tables);
  expect(Object.values(idempotency_records.compositePrimaryKeys)).toMatchObject(
    [{ columns: ["actor_id", "operation", "key"] }],
  );
  expect(write_assertions).toBeDefined();
  expect(snapshots[6].tables).toEqual(snapshots[5].tables);
  const { media_intents, ...unchanged } = snapshots[7].tables;
  expect(unchanged).toEqual(snapshots[6].tables);
  expect(media_intents.indexes.media_pending_scope.isUnique).toBe(true);
  const { media_intents: updated, ...priorTables } = snapshots[8].tables;
  expect(priorTables).toEqual(unchanged);
  expect(updated).toMatchObject(media_intents);
  expect(updated.columns.absence_checks.default).toBe(0);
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

test("fresh migrations seed only the singleton and reruns preserve its revision", async () => {
  for (const table of [
    ...catalogTables,
    "media_intents",
    "idempotency_records",
    "write_assertions",
  ])
    expect(
      await db.prepare(`SELECT count(*) FROM ${table}`).first("count(*)"),
    ).toBe(0);
  expect(await db.prepare("PRAGMA foreign_key_check").raw()).toEqual([]);
  const menu = () => db.prepare("SELECT * FROM menu_order").all();
  const { results } = await menu();
  expect(results).toEqual([
    { id: 1, order_version: 1, last_updated_at: expect.any(Number) },
  ]);
  expect(results[0].last_updated_at).toBeGreaterThanOrEqual(startedAt);
  expect(results[0].last_updated_at).toBeLessThanOrEqual(Date.now());
  await db.prepare("UPDATE menu_order SET order_version=2 WHERE id=1").run();
  const profile = crypto.randomUUID();
  await staffFixture(db, profile);
  const key = crypto.randomUUID();
  await db
    .prepare(
      "INSERT INTO idempotency_records VALUES (?,'test.item.v1',?,?,204,NULL,1,86400001)",
    )
    .bind(profile, key, "a".repeat(64))
    .run();
  await server.getWorker<Bindings>().applyD1Migrations("DB");
  expect(await db.prepare("SELECT key FROM idempotency_records").raw()).toEqual(
    [[key]],
  );
  expect((await menu()).results).toEqual([{ ...results[0], order_version: 2 }]);
  expect(
    (
      await db.prepare("SELECT name FROM d1_migrations ORDER BY name").raw()
    ).flat(),
  ).toEqual(sqlFiles);
  for (const sql of [
    "INSERT INTO menu_order VALUES (2,1,100)",
    "INSERT INTO menu_order VALUES (1,1,100)",
    "UPDATE menu_order SET order_version=0 WHERE id=1",
    "UPDATE menu_order SET order_version=9007199254740992 WHERE id=1",
    "UPDATE menu_order SET order_version=1.5 WHERE id=1",
    "UPDATE menu_order SET last_updated_at='bad' WHERE id=1",
    "DELETE FROM menu_order WHERE id=1",
  ])
    await expect(db.prepare(sql).run()).rejects.toThrow(
      /constraint|MENU_ORDER_REQUIRED/i,
    );
});

test("operators require the complete Wrangler history in release order", async () => {
  await expect(checkMigrations(db)).resolves.toBeUndefined();
  const other = (await server.getWorker<Bindings>("other").getEnv()).DB;
  await expect(checkMigrations(other)).rejects.toThrow(/d1_migrations/);
  await other
    .prepare("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)")
    .run();
  try {
    for (const history of [
      [],
      sqlFiles.slice(0, 2),
      sqlFiles.slice(0, -1),
      sqlFiles.filter((_, index) => index !== 2),
      [...sqlFiles].reverse(),
      [...sqlFiles, "unexpected.sql"],
    ]) {
      await other.batch([
        other.prepare("DELETE FROM d1_migrations"),
        ...history.map((name) =>
          other
            .prepare("INSERT INTO d1_migrations (name) VALUES (?)")
            .bind(name),
        ),
      ]);
      await expect(checkMigrations(other)).rejects.toThrow(
        "Migration history mismatch",
      );
    }
  } finally {
    await other.prepare("DROP TABLE d1_migrations").run();
  }
});

async function staffFixture(database: D1Database, profile: string) {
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
  const profile = crypto.randomUUID();
  await staffFixture(other, profile);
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
  await migrate(other, 2, 4);
  expect(
    await other
      .prepare("SELECT order_version FROM menu_order WHERE id=1")
      .first("order_version"),
  ).toBe(1);
  await other.batch([
    other.prepare(
      "INSERT INTO categories (id,name,normalized_name,sort_order,created_at,last_updated_at) VALUES ('group','Café','cafe',100,100,100)",
    ),
    other.prepare(
      "INSERT INTO products (id,name,normalized_name,category_id,sort_order,created_at,last_updated_at,sale_price) VALUES ('item','Tea','tea','group',100,100,100,0)",
    ),
    other.prepare(
      "INSERT INTO product_inventory VALUES ('item',1,'kg',1001,NULL)",
    ),
    other.prepare("INSERT INTO product_menu VALUES ('item',1,0)"),
    other
      .prepare("INSERT INTO media_assets VALUES ('tea','image/png',100,?,100)")
      .bind(profile),
    other.prepare(
      "UPDATE products SET image_key='tea',image_url='https://example.com/tea' WHERE id='item'",
    ),
    other.prepare("UPDATE menu_order SET order_version=3 WHERE id=1"),
  ]);
  const catalogState = () =>
    Promise.all([
      ...[...catalogTables, "menu_order"].map((table) =>
        other.prepare(`SELECT * FROM ${table}`).raw(),
      ),
      other
        .prepare(
          "SELECT name,sql FROM sqlite_master WHERE type='index' AND tbl_name NOT IN ('idempotency_records','write_assertions','media_intents') ORDER BY name",
        )
        .raw(),
    ]);
  const originalCatalog = await catalogState();
  await migrate(other, 4, 5);
  expect(await catalogState()).toEqual(originalCatalog);
  const triggers = () =>
    other
      .prepare(
        "SELECT name,sql FROM sqlite_master WHERE type='trigger' ORDER BY name",
      )
      .raw();
  const priorTriggers = await triggers();
  await migrate(other, 5, 6);
  expect(await triggers()).toEqual(priorTriggers);
  const key = crypto.randomUUID();
  await other
    .prepare(
      "INSERT INTO idempotency_records VALUES (?,'test.item.v1',?,?,204,NULL,1,86400001)",
    )
    .bind(profile, key, "a".repeat(64))
    .run();
  const records = () =>
    other.prepare("SELECT * FROM idempotency_records").raw();
  const saved = await records();
  await migrate(other, 6, 7);
  expect(await catalogState()).toEqual(originalCatalog);
  await other
    .prepare("UPDATE products SET deleted_at=last_updated_at WHERE id='item'")
    .run();
  const historical = await catalogState();
  await migrate(other, 7, 8);
  expect(await other.prepare("SELECT * FROM media_intents").raw()).toEqual([]);
  for (const state of ["ready", "pending", "retired"]) {
    await other
      .prepare(
        "INSERT INTO media_intents VALUES (?,?,?,'catalog.media.upload.v1',?,?,?,'image/png',100,?,100,?)",
      )
      .bind(
        state === "ready" ? "tea" : state,
        crypto.randomUUID(),
        profile,
        crypto.randomUUID(),
        "a".repeat(64),
        "b".repeat(64),
        state,
        state === "ready" ? null : 200,
      )
      .run();
  }
  const intents = await other
    .prepare("SELECT * FROM media_intents ORDER BY object_key")
    .raw();
  await migrate(other, 8);
  expect(
    await other
      .prepare("SELECT * FROM media_intents ORDER BY object_key")
      .raw(),
  ).toEqual(intents.map((row) => [...row, 0]));
  expect(
    await other
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND name IN ('media_cleanup_due','media_verification_due') ORDER BY name",
      )
      .raw(),
  ).toEqual([["media_cleanup_due"], ["media_verification_due"]]);
  await expect(
    other.prepare("DELETE FROM media_assets WHERE key='tea'").run(),
  ).rejects.toThrow(/foreign key/i);
  expect(await records()).toEqual(saved);
  const upgraded = await triggers();
  expect(
    upgraded.filter(([name]) => name !== "idempotency_assertion_reason"),
  ).toEqual(priorTriggers);
  expect(upgraded).toHaveLength(priorTriggers.length + 1);
  await expect(
    other
      .prepare("INSERT INTO write_assertions VALUES ('VERSION_MISMATCH')")
      .run(),
  ).rejects.toThrow("IDEMPOTENCY_VERSION_MISMATCH");
  expect(await other.prepare("SELECT * FROM write_assertions").raw()).toEqual(
    [],
  );
  await expect(
    other
      .prepare("UPDATE products SET normalized_name='' WHERE id='item'")
      .run(),
  ).rejects.toThrow("EMPTY_PRODUCT_NAME_KEY");
  await expect(other.prepare("DELETE FROM menu_order").run()).rejects.toThrow(
    "MENU_ORDER_REQUIRED",
  );
  expect(await catalogState()).toEqual(historical);
  expect(await state()).toEqual(before);
  expect(
    await other
      .prepare("SELECT order_version FROM menu_order")
      .first("order_version"),
  ).toBe(3);
  await expect(
    other
      .prepare("UPDATE staff_users SET role='user' WHERE id=?")
      .bind(profile)
      .run(),
  ).rejects.toThrow("LAST_OWNER");
  await other
    .prepare("UPDATE staff_users SET name='Sam' WHERE id=?")
    .bind(profile)
    .run();
  expect(
    await other
      .prepare("SELECT name FROM auth_users WHERE id='subject'")
      .first("name"),
  ).toBe("Sam");
  expect(await other.prepare("PRAGMA foreign_key_check").raw()).toEqual([]);
});

test("completed scopes enforce uniqueness, restrictive actor lifecycle, bounded UTF-8 JSON and storage types", async () => {
  const profile = crypto.randomUUID(),
    key = "aaaa0000-0000-4000-8000-000000000000";
  await db.batch([
    db
      .prepare(
        "INSERT INTO auth_users (id,name,email,created_at,updated_at) VALUES (?,'Pat','pat@example.com',100,100)",
      )
      .bind(profile),
    db
      .prepare(
        "INSERT INTO staff_users (id,auth_subject,name,role,created_at,updated_at) VALUES (?,?,'Pat','admin',100,100)",
      )
      .bind(profile, profile),
  ]);
  const insert = () =>
    db
      .prepare(
        "INSERT INTO idempotency_records VALUES (?,'test.item.v1',?,?,201,?,100,86400100)",
      )
      .bind(profile, key, "a".repeat(64), '{"data":1}')
      .run();
  await insert();
  try {
    await expect(insert()).rejects.toThrow(/unique/i);
    await expect(
      db.prepare("DELETE FROM staff_users WHERE id=?").bind(profile).run(),
    ).rejects.toThrow(/foreign key/i);
    for (const invalid of [
      "operation='wrong name'",
      "operation=printf('%098d',1)||'.v1'",
      "operation='test.v1'||char(0)",
      "key=upper(key)",
      "key='not-a-key'",
      "key='00000000-0000-4000-8000-00000000000g'",
      "request_hash=upper(request_hash)",
      "request_hash='a'",
      "request_hash=zeroblob(64)",
      "response_status=202",
      "response_status=204",
      "response_body=NULL",
      "response_body='['",
      "response_body='[]'",
      "response_body='null'",
      "response_body='{}'||char(0)",
      "response_body='{\"data\":\"'||replace(hex(zeroblob(12000)),'0','界')||'\"}'",
      "created_at=-1",
      "created_at=1.5",
      "expires_at='bad'",
      "expires_at=created_at",
      "expires_at=2592000101",
      "created_at=253402300799999,expires_at=253402300800000",
    ])
      await expect(
        db
          .prepare(`UPDATE idempotency_records SET ${invalid} WHERE key=?`)
          .bind(key)
          .run(),
        invalid,
      ).rejects.toThrow(/constraint|malformed/i);
    for (const reason of ["precondition", "audit", "other"])
      await expect(
        db
          .prepare("INSERT INTO write_assertions VALUES (?)")
          .bind(reason)
          .run(),
      ).rejects.toThrow(/constraint/i);
    expect(await db.prepare("SELECT * FROM write_assertions").raw()).toEqual(
      [],
    );
    expect(await db.prepare("PRAGMA foreign_key_check").raw()).toEqual([]);
  } finally {
    await db
      .prepare("DELETE FROM idempotency_records WHERE actor_id=?")
      .bind(profile)
      .run();
  }
});
