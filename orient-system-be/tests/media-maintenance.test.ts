import { expect, test, vi } from "vitest";
import worker from "../apps/api/src/index.ts";
import { cleanupMedia } from "../apps/api/src/modules/catalog/index.ts";
import { env, db } from "./harness.ts";
import {
  admin,
  query,
  traceDatabase,
  uuid,
  type BoundQuery,
} from "./categories-fixture.ts";
import {
  asset,
  bytes,
  call,
  due,
  intercept,
  item,
  png,
  published,
  upload,
} from "./media-fixture.ts";
import { create } from "./products-fixture.ts";

async function explain({ sql, values }: BoundQuery) {
  const plan = await query("EXPLAIN QUERY PLAN " + sql, ...values).all<{
    detail: string;
  }>();
  return plan.results.map((r) => r.detail).join("\n");
}

test("MEDIA-13 ready, reservation, publication, reference and ordered claim queries use indexes", async () => {
  const { database, queries } = traceDatabase();
  const image = await asset(await upload(uuid(), { database }));
  await call("GET", published(image.key), undefined, { database });
  expect(
    (await call("DELETE", item(image.key), undefined, { database })).status,
  ).toBe(204);
  expect((await cleanupMedia({ ...env, DB: database })).claimed).toBe(1);
  const plan = (predicate: string) =>
    explain(queries.find((q) => q.sql.includes(predicate))!);
  const read = await plan("p.image_key=a.key");
  expect(read).toMatch(/SEARCH a USING INDEX sqlite_autoindex_media_assets/);
  expect(read).toMatch(/SEARCH i USING INDEX sqlite_autoindex_media_intents/);
  expect(read).toMatch(/SEARCH p USING INDEX products_by_image/);
  expect(read).toMatch(/SEARCH m USING INDEX sqlite_autoindex_product_menu/);
  expect(read).toMatch(
    /SEARCH v USING INDEX sqlite_autoindex_product_inventory/,
  );
  expect(await plan("INSERT INTO media_intents")).toMatch(
    /media_pending_scope/,
  );
  expect(await plan("DELETE FROM media_assets")).toMatch(/products_by_image/);
  const due = await plan("ORDER BY due_at,object_key");
  expect(due).toMatch(/SEARCH .*media_due/);
  expect(due).not.toMatch(/TEMP B-TREE|SCAN media_intents/);
});

test("MEDIA-13 bounded disjoint claims advance beyond failures, concurrent cleanup and late repeats", async () => {
  const { key } = await asset(await upload());
  await create({ name: "Live", imageKey: key });
  const loose = await asset(await upload());
  const unknown = uuid();
  await env.MEDIA.put(unknown, "untouched");
  // Synthetic due records have no objects. Only the last row has real private bytes.
  await query(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<34)
 INSERT INTO media_intents SELECT printf('due-%03d',i),generation,actor_id,operation,
 client_key,request_hash,sha256,content_type,size_bytes,'retired',0,i FROM n,media_intents WHERE object_key=?`,
    key,
  ).run();
  const { key: last } = await asset(await upload());
  const failing = intercept(env.MEDIA, {
    async delete() {
      throw new Error("private failure");
    },
  });
  expect(
    (await call("DELETE", item(last), undefined, { bucket: failing })).status,
  ).toBe(204);
  expect(await bytes(last)).toEqual(png);
  const observed: string[] = [];
  const MEDIA = intercept(env.MEDIA, {
    async head(k) {
      observed.push(k);
      if (k === "due-001") throw new Error("private failure");
      return env.MEDIA.head(k);
    },
  });
  const results = await Promise.all([
    cleanupMedia({ ...env, MEDIA }),
    cleanupMedia({ ...env, MEDIA }),
  ]);
  expect(results.map((r) => r.claimed)).toEqual([16, 16]);
  expect(results.reduce((n, r) => n + r.storageFailures, 0)).toBe(1);
  expect(new Set(observed).size).toBe(32);
  expect(observed).not.toContain(last);
  expect(await cleanupMedia(env)).toMatchObject({ claimed: 3, removed: 1 });
  expect(await env.MEDIA.head(last)).toBeNull();
  expect((await cleanupMedia(env)).claimed).toBe(0);
  const dates = await query(
    "SELECT object_key,due_at FROM media_intents WHERE object_key IN ('due-001','due-002') ORDER BY object_key",
  ).raw<[string, number]>();
  expect(dates[1][1] - dates[0][1]).toBeGreaterThan(22 * 3600000);
  expect(await bytes(key)).toEqual(png);
  expect(await bytes(loose.key)).toEqual(png);
  expect(await (await env.MEDIA.get(unknown))!.text()).toBe("untouched");
  await due(last);
  expect(await cleanupMedia(env)).toMatchObject({ claimed: 1, removed: 0 });
  expect(
    await query(
      "SELECT count(*) FROM media_intents WHERE state='retired'",
    ).raw(),
  ).toEqual([[35]]);
});

test("MEDIA-13 cleanup checks durable absence and ownership, reports failures without blocking other jobs", async () => {
  const { key } = await asset(await upload());
  await create({ name: "Reference", imageKey: key });
  await query(
    "UPDATE media_intents SET state='retired',due_at=1 WHERE object_key=?",
    key,
  ).run();
  const image = await asset(await upload());
  const bucket = intercept(env.MEDIA, {
    async delete() {
      throw new Error("private failure");
    },
  });
  await call("DELETE", item(image.key), undefined, { bucket });
  await query("INSERT INTO login_limits VALUES (?,0,1)", key).run();
  await query(
    "UPDATE idempotency_records SET created_at=1,expires_at=86400001 WHERE actor_id=?",
    admin.id,
  ).run();
  await expect(
    worker.scheduled({} as ScheduledController, { ...env, MEDIA: bucket }),
  ).rejects.toThrow("Media cleanup failed");
  expect(await bytes(key)).toEqual(png);
  expect(await bytes(image.key)).toEqual(png);
  expect(
    await query("SELECT * FROM login_limits WHERE source=?", key).raw(),
  ).toEqual([]);
  expect(
    await query(
      "SELECT * FROM idempotency_records WHERE actor_id=?",
      admin.id,
    ).raw(),
  ).toEqual([]);
  expect(console.error).toHaveBeenCalledWith(
    expect.objectContaining({
      action: "media.cleanup",
      status: "incomplete",
      claimed: 2,
      databaseFailures: 1,
      storageFailures: 1,
    }),
  );
  const DB = intercept(db, {
    prepare(sql) {
      if (sql.includes("media_intents")) throw new Error("private failure");
      return db.prepare(sql);
    },
  });
  await expect(
    worker.scheduled({} as ScheduledController, { ...env, DB }),
  ).rejects.toThrow("Media cleanup failed");
  expect(console.error).toHaveBeenCalledWith(
    expect.objectContaining({ action: "media.cleanup", failure: "database" }),
  );
  const logs = JSON.stringify([
    ...vi.mocked(console.error).mock.calls,
    ...vi.mocked(console.info).mock.calls,
  ]);
  for (const privateText of [key, image.key, admin.cookie, "private failure"])
    expect(logs).not.toContain(privateText);
  await due(image.key);
  expect((await cleanupMedia(env)).removed).toBe(1);
});
