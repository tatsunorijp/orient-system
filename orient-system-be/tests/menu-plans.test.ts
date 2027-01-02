import { expect, test } from "vitest";
import {
  maxMenuEntities,
  maxReorderBytes,
  maxTimestampMs,
} from "../packages/catalog/values.ts";
import { db } from "./harness.ts";
import {
  failure,
  products,
  query,
  send,
  traceDatabase,
  uuid,
  type BoundQuery,
} from "./categories-fixture.ts";
import {
  menu,
  onCommit,
  publicPath,
  group,
  request,
  submit,
  receipt,
  snapshot,
} from "./menu-fixture.ts";
import { both, create } from "./products-fixture.ts";

const bytes = (text: string) => Buffer.byteLength(text);
async function explain({ sql, values }: BoundQuery) {
  const { results } = await query("EXPLAIN QUERY PLAN " + sql, ...values).all<{
    detail: string;
  }>();
  return results.map((row) => row.detail).join("\n");
}
function metrics(batch: BoundQuery[]) {
  const sizes = batch.map((q) =>
    q.values.filter((v) => typeof v === "string").map(bytes),
  );
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const sql = batch.map((q) => bytes(q.sql)),
    binds = batch.map((q) => q.values.length);
  const totals = {
    statements: batch.length,
    sql: sum(sql),
    maxSql: Math.max(...sql),
    bindings: sum(binds),
    maxBindings: Math.max(...binds),
    strings: sum(sizes.flat()),
    maxString: Math.max(...sizes.flat()),
    maxStatement: Math.max(...sizes.map(sum)),
  };
  expect(totals.statements).toBeLessThanOrEqual(64);
  expect(totals.maxSql).toBeLessThanOrEqual(16000);
  expect(totals.sql).toBeLessThanOrEqual(131072);
  expect(totals.bindings).toBeLessThanOrEqual(1024);
  expect(totals.maxBindings).toBeLessThanOrEqual(100);
  expect(totals.strings).toBeLessThanOrEqual(524288);
  expect(totals.maxString).toBeLessThanOrEqual(65536);
  expect(totals.maxStatement).toBeLessThanOrEqual(131072);
  return totals;
}
async function categories(count: number) {
  const ids = Array.from({ length: count }, uuid);
  await query(
    `INSERT INTO categories(id,name,normalized_name,sort_order,created_at,last_updated_at)
    SELECT value,value,value,key,100,100 FROM json_each(?)`,
    JSON.stringify(ids),
  ).run();
  return ids;
}

test.each([
  [60, 300],
  [1, maxMenuEntities - 1],
  [maxMenuEntities, 0],
])(
  "MENU-10 actual plans and full replacement for %i categories and %i products",
  async (n, m) => {
    const ids = await categories(n);
    const members = await products(ids[0], m);
    await query("INSERT INTO product_menu SELECT id,1,1 FROM products").run();
    if (n === 1) {
      // Stress every tuple with 16-digit positions/versions and 15-digit times.
      await query(
        "UPDATE products SET version=?,sort_order=?,last_updated_at=?",
        Number.MAX_SAFE_INTEGER - 1,
        Number.MAX_SAFE_INTEGER,
        maxTimestampMs,
      ).run();
      members.sort();
    }
    const admin = traceDatabase(),
      pub = traceDatabase(),
      write = traceDatabase();
    const t = performance.now();
    const res = await send("GET", menu, undefined, admin);
    const body = await res.text();
    const t1 = performance.now();
    expect(res.status).toBe(200);
    expect(JSON.parse(body).data.categories).toHaveLength(n);
    expect(JSON.parse(body).data.products).toHaveLength(m);
    const published = await send("GET", publicPath, undefined, pub);
    const output = await published.text();
    const t2 = performance.now();
    expect(published.status).toBe(200);
    expect(JSON.parse(output).data.products).toHaveLength(m);
    expect(admin.batches.map((b) => b.length)).toEqual([3]);
    expect(pub.queries).toHaveLength(1);
    const change = request(
      ...ids
        .map((id, i) => group(id, ...(i ? [] : members.reverse())))
        .reverse(),
    );
    const payload = JSON.stringify(change);
    expect(bytes(payload)).toBeGreaterThan(8192);
    expect(bytes(payload)).toBeLessThan(maxReorderBytes);
    const start = performance.now();
    await receipt(await submit(payload, write), 2);
    const end = performance.now();
    expect(write.batches).toHaveLength(2);
    const [plan, batch] = write.batches;
    expect(plan).toHaveLength(3);
    const totals = metrics(batch);
    console.log({
      n,
      m,
      admin: bytes(body),
      public: bytes(output),
      input: bytes(payload),
      ...totals,
      ms: [t1 - t, t2 - t1, end - start].map(Math.round),
    });
    const result = await snapshot();
    expect(result.categories.map((c) => c.id)).toEqual(ids.reverse());
    expect(result.products.map((p) => p.id)).toEqual(members);
    if (n === 1) {
      expect(
        result.products.every(
          (p) =>
            p.version === Number.MAX_SAFE_INTEGER &&
            Date.parse(p.lastUpdatedAt) === maxTimestampMs,
        ),
      ).toBe(true);
      expect(
        batch.filter((q) => q.sql.startsWith('UPDATE "products"')).length,
      ).toBeGreaterThan(1);
    }
    if (n !== 60) return;
    const proofs = batch.filter((q) => q.sql.includes("json_each"));
    const details = await Promise.all(
      [...admin.batches[0], pub.queries[0], ...plan, ...proofs].map(explain),
    );
    console.log(details);
    expect(details[0]).toMatch(/INTEGER PRIMARY KEY/);
    expect(details[1]).toMatch(/active_category_order/);
    expect(details[1]).toMatch(/products_by_category/);
    for (const plan of details.slice(2, 4)) {
      expect(plan).toMatch(/product_menu/);
      expect(plan).toMatch(/product_inventory/);
      expect(plan).toMatch(/categories/);
    }
    for (const plan of details.slice(7)) {
      expect(plan).toMatch(/VIRTUAL TABLE/);
      expect(plan).toMatch(/SEARCH .*INDEX/);
    }
  },
);

test("MENU-13 admission uses two bounded probes within the order read and assertion", async () => {
  await categories(60);
  await products(null, maxMenuEntities - 61);
  await query("INSERT INTO product_menu SELECT id,1,1 FROM products").run();
  let results!: D1Result[];
  const trace = traceDatabase(
    onCommit(async (statements) => {
      results = await db.batch(statements);
      return results;
    }),
  );
  await create(both, trace);
  const [batch] = trace.batches;
  const checks = trace.queries.filter((q) => q.sql.includes("UNION ALL"));
  expect(checks).toHaveLength(2);
  const [read, guard] = checks;
  expect(read.sql).toMatch(/^SELECT .*order_version/);
  expect(guard.values).toContain("MEMBERSHIP_CHANGED");
  for (const statement of checks) {
    expect(statement.values).toContain(maxMenuEntities - 1);
    const plan = await explain(statement);
    expect(plan).toMatch(/active_category_(order|name)/);
    expect(plan).toMatch(/SCAN m\b/);
    expect(plan).toMatch(/SEARCH p USING INDEX .*\(id=\?\)/);
    expect(plan).not.toMatch(/TEMP B-TREE/);
    console.log(plan);
  }
  const guardMeta = results[batch.indexOf(guard)].meta;
  expect(guardMeta.rows_written).toBe(0);
  // Repeat only the captured read. More trailing members must not require
  // a full count of an oversized import.
  const probe = () =>
    query(read.sql, ...read.values).all<{ hasRoom: number }>();
  const full = await probe();
  expect(full.results[0].hasRoom).toBe(0);
  await products(null, 1000);
  await query(
    "INSERT INTO product_menu SELECT id,1,1 FROM products WHERE id NOT IN (SELECT product_id FROM product_menu)",
  ).run();
  const excess = await probe();
  expect(excess.meta.rows_read).toBe(full.meta.rows_read);
  console.log({
    ...metrics(batch),
    guardRowsRead: guardMeta.rows_read,
    fullRowsRead: full.meta.rows_read,
    excessRowsRead: excess.meta.rows_read,
    probes: checks.map((q) => ({
      sqlBytes: bytes(q.sql),
      binds: q.values.length,
    })),
  });
});

test("MENU-10 reads and input reject excess without dispatching business statements", async () => {
  const ids = await products(null, maxMenuEntities + 1);
  await query("INSERT INTO product_menu SELECT id,1,1 FROM products").run();
  for (const path of [menu, publicPath])
    await failure(await send("GET", path), 503, "SERVICE_UNAVAILABLE");
  for (const [input, expected] of [
    [request(group(null, ...ids)), 0],
    [request(), 1],
  ] as const) {
    const trace = traceDatabase();
    await failure(await submit(input, trace), 503, "SERVICE_UNAVAILABLE");
    expect(trace.batches).toHaveLength(expected);
  }
  expect(
    await db
      .prepare("SELECT order_version FROM menu_order")
      .first("order_version"),
  ).toBe(1);
  expect(
    await db
      .prepare("SELECT count(*) AS n FROM idempotency_records")
      .first("n"),
  ).toBe(0);
});
