import { expect, test } from "vitest";
import { z } from "zod";
import { maxTimestampMs } from "../packages/catalog/values.ts";
import { db } from "./harness.ts";
import {
  admin,
  beforeBatch,
  deletion,
  failure,
  products,
  query,
  seed,
  send,
  state,
  traceDatabase,
  uuid,
  withFault,
  type BoundQuery,
} from "./categories-fixture.ts";

const chunkLimit = 64 * 1024;
const proofLimit = 496 * 1024;
const updated = 1_700_000_000_000;
const tail = 800;
const max = Number.MAX_SAFE_INTEGER;
const bytes = (text: string) => Buffer.byteLength(text, "utf8");

// Measure the independent expected rows, including JSON delimiters. A UUID
// has constant width, but versions, positions and nullable flags do not.
function boundaries() {
  const before = [0],
    after = [0];
  function append(chunks: number[], tuple: unknown[]) {
    const size = bytes(JSON.stringify(tuple));
    const last = chunks.length - 1;
    if (chunks[last] === 0) chunks[last] = size + 2;
    else if (chunks[last] + 1 + size > chunkLimit) chunks.push(size + 2);
    else chunks[last] += size + 1;
  }
  const id = uuid();
  let firstSplit = 0,
    lastFitBytes = 0,
    end = tail;
  for (let n = 1; n <= 10_000; n++) {
    const enabled = n % 3 === 0 ? null : n % 3 === 1 ? 1 : 0;
    const available = enabled === null ? null : n % 2;
    const position = n * 10;
    if (enabled) end += 100;
    append(before, [id, 9, position, enabled, available, updated]);
    append(after, [id, 10, enabled ? end : position, enabled, available]);
    if (!firstSplit && before.length > 1 && after.length > 1) firstSplit = n;
    const total = [...before, ...after].reduce((sum, size) => sum + size, 0);
    if (total > proofLimit)
      return {
        firstSplit,
        lastFit: n - 1,
        lastFitBytes,
        oversizedBytes: total,
      };
    lastFitBytes = total;
  }
  throw new Error("Expected the byte budget to bind before the row ceiling");
}
const bounds = boundaries();

async function group(size: number) {
  const id = await seed();
  const ids = await products(id, size);
  const [historical] = await products(id, 1);
  const [outside] = await products(null, 1);
  await db.batch([
    query("UPDATE products SET sort_order=? WHERE id=?", tail, outside),
    query(
      "UPDATE products SET deleted_at=200,last_updated_at=200,version=2 WHERE id=?",
      historical,
    ),
    query(
      "UPDATE products SET last_updated_at=?,version=9 WHERE category_id=? AND deleted_at IS NULL",
      updated,
      id,
    ),
    query(
      `INSERT INTO product_menu SELECT id,sort_order%30=10,sort_order/10%2
      FROM products WHERE category_id=? AND deleted_at IS NULL AND sort_order%30<>0`,
      id,
    ),
    query(
      "INSERT INTO product_menu VALUES (?,1,1),(?,1,1)",
      outside,
      historical,
    ),
  ]);
  return { id, ids, outside };
}

const tuples = z.array(z.tuple([z.uuid()]).rest(z.unknown()));
function chunks(batch: BoundQuery[], phase: string) {
  return batch
    .filter((q) => q.sql.includes("json_each") && q.values[0] === phase)
    .map((q) =>
      q.values.find(
        (v): v is string => typeof v === "string" && v.startsWith("[["),
      )!,
    );
}

test.each([0, 128, bounds.firstSplit, bounds.lastFit])(
  "CAT-22/23/25 DELETE verifies every one of %i active members in one batch",
  async (size) => {
    const { id, ids } = await group(size);
    const before = await state();
    const key = uuid();
    const { database, batches } = traceDatabase();
    const res = await send("DELETE", deletion(id), undefined, {
      key,
      database,
    });
    expect(res.status).toBe(204);
    expect(batches).toHaveLength(1);
    const [batch] = batches;
    expect(
      batch.filter((q) => q.sql.startsWith("UPDATE products")),
    ).toHaveLength(1);
    const guards = chunks(batch, "MEMBERSHIP_CHANGED");
    const results = chunks(batch, "postcondition");
    for (const proof of [guards, results]) {
      if (size >= bounds.firstSplit) expect(proof.length).toBeGreaterThan(1);
      for (const chunk of proof)
        expect(bytes(chunk)).toBeLessThanOrEqual(chunkLimit);
      expect(
        proof.flatMap((chunk) =>
          tuples.parse(JSON.parse(chunk)).map((row) => row[0]),
        ),
      ).toEqual(ids);
    }
    const total = [...guards, ...results].reduce(
      (sum, chunk) => sum + bytes(chunk),
      0,
    );
    expect(total).toBeLessThanOrEqual(proofLimit);
    if (size === bounds.lastFit) expect(total).toBe(bounds.lastFitBytes);
    const after = await state();
    const time = after.categories[0].deleted_at;
    expect(time).toBeGreaterThanOrEqual(updated);
    expect(after.categories).toEqual([
      {
        ...before.categories[0],
        deleted_at: time,
        last_updated_at: time,
        version: 2,
      },
    ]);
    let end = tail;
    expect(after.products).toEqual(
      before.products.map((row) => {
        if (row.category_id !== id || row.deleted_at !== null) return row;
        const enabled = Number(row.sort_order) % 30 === 10;
        if (enabled) end += 100;
        return {
          ...row,
          category_id: null,
          version: 10,
          last_updated_at: time,
          sort_order: enabled ? end : row.sort_order,
        };
      }),
    );
    expect(after.menu).toEqual(before.menu);
    expect(after.revision).toEqual({
      id: 1,
      order_version: Number(before.revision.order_version) + 1,
      last_updated_at: time,
    });
    expect(after.audits).toEqual([
      expect.objectContaining({
        action: "category.deleted",
        actor_user_id: admin.id,
        resource_id: id,
        request_id: res.headers.get("X-Request-Id"),
      }),
    ]);
    expect(after.records).toEqual([
      expect.objectContaining({
        operation: "catalog.category.delete.v1",
        key,
        response_status: 204,
        response_body: null,
      }),
    ]);
    expect(after.assertions).toEqual([]);
    expect(
      (await send("DELETE", deletion(id), undefined, { key, database })).status,
    ).toBe(204);
    expect(batches).toHaveLength(1);
    expect(await state()).toEqual(after);
  },
  15000,
);

test.each(["version", "equal-size swap"])(
  "CAT-24 DELETE rejects a later-chunk %s at dispatch",
  async (mode) => {
    const { id, ids } = await group(bounds.firstSplit);
    const last = ids.at(-1)!;
    const [other] = await products(null, 1);
    let changed!: Awaited<ReturnType<typeof state>>;
    const { database, batches } = traceDatabase(
      beforeBatch(async () => {
        if (mode === "version")
          await query(
            "UPDATE products SET version=version+1 WHERE id=?",
            last,
          ).run();
        else
          await query(
            "UPDATE products SET category_id=CASE WHEN id=? THEN NULL ELSE ? END WHERE id IN (?,?)",
            last,
            id,
            last,
            other,
          ).run();
        changed = await state();
      }),
    );
    await failure(
      await send("DELETE", deletion(id), undefined, { database }),
      409,
      "CATALOG_CONFLICT",
    );
    const guards = chunks(batches[0], "MEMBERSHIP_CHANGED");
    expect(guards[0]).not.toContain(last);
    expect(guards.at(-1)).toContain(last);
    expect(await state()).toEqual(changed);
  },
);

test("CAT-25 rejects the first oversized combined proof before dispatch", async () => {
  expect(bounds.lastFit + 1).toBeLessThan(10_000);
  expect(bounds.oversizedBytes).toBeGreaterThan(proofLimit);
  const { id } = await group(bounds.lastFit + 1);
  const before = await state();
  const { database, batches, queries } = traceDatabase();
  await failure(
    await send("DELETE", deletion(id), undefined, { database }),
    503,
    "SERVICE_UNAVAILABLE",
  );
  expect(queries.some((q) => q.sql.includes("AS tailId"))).toBe(true);
  expect(batches).toHaveLength(0);
  expect(await state()).toEqual(before);
}, 15000);

test("CAT-25 rejects a count over the row ceiling before loading the group", async () => {
  const id = await seed();
  await products(id, 10_001);
  const { database, batches, queries } = traceDatabase();
  await failure(
    await send("DELETE", deletion(id), undefined, { database }),
    503,
    "SERVICE_UNAVAILABLE",
  );
  expect(queries.some((q) => q.sql.includes("SELECT p.id,p.version"))).toBe(
    false,
  );
  expect(batches).toHaveLength(0);
  expect(
    await query(
      "SELECT count(*) AS n FROM products WHERE category_id=? AND version=1",
      id,
    ).first("n"),
  ).toBe(10_001);
});

test.each(["audit", "postcondition", "completion"] as const)(
  "CAT-27 rolls back a multi-chunk DELETE on late %s failure",
  async (mode) => {
    const { id, ids } = await group(bounds.firstSplit);
    const last = ids.at(-1)!;
    const faults = {
      audit: "BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(IGNORE); END",
      postcondition: `AFTER INSERT ON audit_logs BEGIN UPDATE products SET version=version+1 WHERE id='${last}'; END`,
      completion:
        "BEFORE INSERT ON idempotency_records BEGIN SELECT RAISE(IGNORE); END",
    };
    const before = await state();
    const { database, batches } = traceDatabase();
    await withFault(faults[mode], async () => {
      await failure(
        await send("DELETE", deletion(id), undefined, { database }),
        503,
        "SERVICE_UNAVAILABLE",
      );
      expect(batches).toHaveLength(1);
      const results = chunks(batches[0], "postcondition");
      expect(results[0]).not.toContain(last);
      expect(results.at(-1)).toContain(last);
      expect(await state()).toEqual(before);
    });
  },
);

test.each(["exact", "category", "product", "revision", "rank"])(
  "CAT-26 deletion at the safe time and integer limits: %s",
  async (mode) => {
    const { id, ids, outside } = await group(4);
    const version = mode === "category" ? max : max - 1;
    await db.batch([
      query("UPDATE categories SET version=? WHERE id=?", version, id),
      query(
        "UPDATE products SET version=?,last_updated_at=? WHERE id=?",
        mode === "product" ? max : max - 1,
        maxTimestampMs,
        ids[3],
      ),
      query(
        "UPDATE products SET sort_order=? WHERE id=?",
        max - 200 + (mode === "rank" ? 1 : 0),
        outside,
      ),
      query(
        "UPDATE menu_order SET order_version=? WHERE id=1",
        mode === "revision" ? max : max - 1,
      ),
    ]);
    const before = await state();
    const { database, batches } = traceDatabase();
    const result = await send("DELETE", deletion(id, version), undefined, {
      database,
    });
    if (mode !== "exact") {
      await failure(result, 503, "SERVICE_UNAVAILABLE");
      expect(batches).toHaveLength(0);
      expect(await state()).toEqual(before);
      return;
    }
    expect(result.status).toBe(204);
    const after = await state();
    expect(after.categories[0]).toMatchObject({
      version: max,
      deleted_at: maxTimestampMs,
      last_updated_at: maxTimestampMs,
    });
    expect(after.revision).toMatchObject({
      order_version: max,
      last_updated_at: maxTimestampMs,
    });
    expect(after.products.find((p) => p.id === ids[3])).toMatchObject({
      version: max,
      sort_order: max,
      last_updated_at: maxTimestampMs,
      category_id: null,
    });
  },
);
