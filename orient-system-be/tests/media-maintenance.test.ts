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
  intent,
  unavailable,
  withPut,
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
  const claims = await plan("WITH urgent AS MATERIALIZED");
  expect(claims).toMatch(/SEARCH .*media_cleanup_due/);
  expect(claims).toMatch(/SEARCH .*media_verification_due/);
  expect(claims).not.toMatch(/SCAN media_intents/);
  const result = await plan("SET due_at=");
  expect(result).toMatch(
    /SEARCH media_intents USING INDEX (media_cleanup_due|sqlite_autoindex_media_intents).*object_key=/,
  );
  expect(result).not.toMatch(/SCAN media_intents/);
  const due = await plan("min(due_at)");
  expect(due).toMatch(/SEARCH .*media_due/);
  expect(due).not.toMatch(/TEMP B-TREE|SCAN media_intents/);
});

test("MEDIA-13 bounded disjoint claims advance beyond failures, concurrent cleanup and late repeats", async () => {
  const { key } = await asset(await upload());
  await create({ name: "Live", imageKey: key });
  const loose = await asset(await upload());
  const unknown = uuid();
  await env.MEDIA.put(unknown, "untouched");
  // Historical tombstones compete with one new retirement with real private bytes.
  await query(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<34)
 INSERT INTO media_intents SELECT printf('due-%03d',i),generation,actor_id,operation,
 client_key,request_hash,sha256,content_type,size_bytes,'retired',0,i,2 FROM n,media_intents WHERE object_key=?`,
    key,
  ).run();
  const { key: last } = await asset(await upload());
  expect((await call("DELETE", item(last))).status).toBe(204);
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
  expect(observed).toContain(last);
  expect(results.reduce((n, r) => n + r.removed, 0)).toBe(1);
  expect(await cleanupMedia(env)).toMatchObject({
    claimed: 3,
    removed: 0,
    absent: 3,
  });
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
  await call("DELETE", item(image.key));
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
      pending: 2,
      pendingCapped: false,
      oldestDueAgeMs: expect.any(Number),
      claimed: 2,
      processed: 2,
      removed: 0,
      absent: 0,
      deferred: 0,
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

const hour = 3_600_000;
const schedule = (key: string) =>
  query(
    "SELECT state,absence_checks,due_at FROM media_intents WHERE object_key=?",
    key,
  ).first<{ state: string; absence_checks: number | null; due_at: number }>();

async function scheduledAfter(
  key: string,
  start: number,
  hours: number,
  streak: number | null,
) {
  const row = await schedule(key);
  expect(row).toMatchObject({ state: "retired", absence_checks: streak });
  expect(row!.due_at).toBeGreaterThanOrEqual(start + hours * hour);
  expect(row!.due_at).toBeLessThanOrEqual(Date.now() + hours * hour);
}

test("MEDIA-13 five capped intervals require successive negative HEADs, with short retries after loss", async () => {
  const { key } = await asset(await upload());
  expect((await call("DELETE", item(key))).status).toBe(204);
  const lost = intercept(env.MEDIA, {
    async delete(k) {
      await env.MEDIA.delete(k);
      throw new Error("lost acknowledgement");
    },
  });
  let start = Date.now();
  expect(await cleanupMedia({ ...env, MEDIA: lost })).toMatchObject({
    storageFailures: 1,
    removed: 0,
    absent: 0,
  });
  expect(await env.MEDIA.head(key)).toBeNull();
  await scheduledAfter(key, start, 1, null);
  const days = [1, 3, 7, 30, 90, 90];
  for (const [i, delay] of days.entries()) {
    await due(key);
    start = Date.now();
    expect(await cleanupMedia(env)).toMatchObject({
      pending: 1,
      processed: 1,
      absent: 1,
      removed: 0,
    });
    await scheduledAfter(key, start, delay * 24, Math.min(i + 1, 5));
  }
  await due(key);
  start = Date.now();
  const offline = intercept(env.MEDIA, {
    async head() {
      throw new Error("offline");
    },
  });
  expect(await cleanupMedia({ ...env, MEDIA: offline })).toMatchObject({
    storageFailures: 1,
    absent: 0,
  });
  await scheduledAfter(key, start, 1, null);
  await due(key);
  start = Date.now();
  expect((await cleanupMedia(env)).absent).toBe(1);
  await scheduledAfter(key, start, 24, 1);
});

test("MEDIA-13 priority and old checks share full pages beyond daily capacity with bounded work", async () => {
  const { key } = await asset(await upload());
  await query(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<420)
    INSERT INTO media_intents SELECT printf('old-%03d',i),generation,actor_id,operation,
    client_key,request_hash,sha256,content_type,size_bytes,'retired',0,i,5 FROM n,media_intents WHERE object_key=?`,
    key,
  ).run();

  const uploadKey = uuid();
  const lost = withPut(async (...args) => {
    await env.MEDIA.put(...args);
    throw new Error("unknown");
  });
  await unavailable(
    await upload(uploadKey, {
      bucket: intercept(lost, {
        async head() {
          throw new Error("offline");
        },
      }),
    }),
  );
  const expired = (await intent(uploadKey))!.object_key;
  await due(expired);
  expect((await call("DELETE", item(key))).status).toBe(204);
  const seen: string[] = [];
  const removed: string[] = [];
  const MEDIA = intercept(env.MEDIA, {
    async head(k) {
      seen.push(k);
      return env.MEDIA.head(k);
    },
    async delete(k) {
      removed.push(String(k));
      return env.MEDIA.delete(k);
    },
  });
  for (let cycle = 0; cycle < 3; cycle++) {
    // Sustained arrivals, with a deterministic tie-break within each hour.
    await query(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<12)
      INSERT INTO media_intents SELECT printf('retry-%d-%02d',?,i),generation,actor_id,operation,
      client_key,request_hash,sha256,content_type,size_bytes,'retired',0,?,NULL FROM n,media_intents WHERE object_key=?`,
      cycle,
      Date.now(),
      key,
    ).run();
    const { database, queries } = traceDatabase();
    const start = Date.now();
    const result = await cleanupMedia({ ...env, MEDIA, DB: database });
    expect(result).toMatchObject({
      claimed: 16,
      processed: 16,
      storageFailures: 0,
      databaseFailures: 0,
      deferred: 0,
      pending: 384,
      pendingCapped: true,
      removed: cycle === 0 ? 2 : 0,
      absent: cycle === 0 ? 14 : 16,
    });
    expect(result.oldestDueAgeMs).toBeGreaterThanOrEqual(
      start - (cycle * 4 + 1),
    );
    expect(queries).toHaveLength(19);
    const inspected = seen.slice(cycle * 16);
    expect(inspected).toHaveLength(16);
    expect(inspected.filter((k) => k.startsWith("old-")).sort()).toEqual(
      Array.from(
        { length: 4 },
        (_, i) => "old-" + String(cycle * 4 + i + 1).padStart(3, "0"),
      ),
    );
    if (!cycle)
      expect(inspected).toEqual(expect.arrayContaining([expired, key]));
  }
  expect(new Set(seen).size).toBe(48);
  expect(removed.sort()).toEqual([expired, key].sort());
  for (const k of removed) {
    expect(await env.MEDIA.head(k)).toBeNull();
    expect(await schedule(k)).toMatchObject({
      state: "retired",
      absence_checks: 0,
    });
  }
  expect(
    await query(
      "SELECT count(*) FROM media_intents WHERE object_key GLOB 'old-*' AND due_at<=420",
    ).raw(),
  ).toEqual([[408]]);
});

test("MEDIA-13 committed claim interruption and failed scheduling recover without stale acknowledgement", async () => {
  const { key } = await asset(await upload());
  await call("DELETE", item(key));
  const interrupted = intercept(db, {
    async batch(statements) {
      await db.batch(statements);
      throw new Error("lost claim");
    },
  });
  let start = Date.now();
  await expect(cleanupMedia({ ...env, DB: interrupted })).rejects.toThrow();
  await scheduledAfter(key, start, 1, null);
  expect(await bytes(key)).toEqual(png);
  expect((await cleanupMedia(env)).claimed).toBe(0);
  await due(key);
  const unsaved = intercept(db, {
    prepare(statement) {
      if (statement.includes("FROM json_each"))
        throw new Error("lost reschedule");
      return db.prepare(statement);
    },
  });
  start = Date.now();
  expect(await cleanupMedia({ ...env, DB: unsaved })).toMatchObject({
    databaseFailures: 1,
    removed: 1,
  });
  await scheduledAfter(key, start, 1, null);
  expect(await env.MEDIA.head(key)).toBeNull();
  await due(key);
  const held = intercept(env.MEDIA, {
    async head(k) {
      const old = await env.MEDIA.head(k);
      await due(k);
      expect((await cleanupMedia(env)).absent).toBe(1);
      await due(k);
      expect((await cleanupMedia(env)).absent).toBe(1);
      return old;
    },
  });
  start = Date.now();
  expect((await cleanupMedia({ ...env, MEDIA: held })).databaseFailures).toBe(
    1,
  );
  await scheduledAfter(key, start, 72, 2);
});

test("MEDIA-13 time budget defers unstarted work to the next urgent page", async () => {
  const { key } = await asset(await upload());
  await query(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<16)
    INSERT INTO media_intents SELECT printf('work-%02d',i),generation,actor_id,operation,
    client_key,request_hash,sha256,content_type,size_bytes,'retired',0,i,CASE WHEN i<=12 THEN NULL ELSE 4 END
    FROM n,media_intents WHERE object_key=?`,
    key,
  ).run();
  const seen: string[] = [];
  const clock = vi.spyOn(Date, "now");
  const MEDIA = intercept(env.MEDIA, {
    async head(k) {
      seen.push(k);
      clock.mockReturnValue(Date.now() + 16000);
      return env.MEDIA.head(k);
    },
  });
  try {
    expect(await cleanupMedia({ ...env, MEDIA })).toMatchObject({
      claimed: 16,
      processed: 4,
      absent: 4,
      deferred: 12,
    });
  } finally {
    clock.mockRestore();
  }
  expect(seen.filter((k) => Number(k.slice(-2)) > 12)).toHaveLength(1);
  expect((await cleanupMedia(env)).pending).toBe(0);
  expect(
    (
      await query(
        "UPDATE media_intents SET due_at=1 WHERE absence_checks IS NULL AND state='retired'",
      ).run()
    ).meta.changes,
  ).toBe(12);
  expect(await cleanupMedia(env)).toMatchObject({
    processed: 12,
    absent: 12,
    deferred: 0,
  });
  expect(await bytes(key)).toEqual(png);
});
