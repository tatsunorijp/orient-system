import { expect, test } from "vitest";
import {
  collection,
  deletion,
  item,
  products,
  query,
  read,
  seed,
  send,
  traceDatabase,
  type BoundQuery,
} from "./categories-fixture.ts";

async function explain({ sql, values }: BoundQuery) {
  const result = await query("EXPLAIN QUERY PLAN " + sql, ...values).all<{
    detail: string;
  }>();
  const details = result.results.map((row) => row.detail);
  return details;
}

const byCategory =
  /SEARCH .*\bproducts_by_category\b.*category_id=.*deleted_at=/i;
const byName = /SEARCH .*\bactive_category_name\b.*normalized_name=/i;
const using = (access: RegExp) =>
  expect.arrayContaining([expect.stringMatching(access)]);

test("CAT-13 list and total share a name filter and snapshot, only the page computes counts", async () => {
  const id = await seed("Café %_'");
  await products(id, 2);
  await seed("Tea", 200, "Café %_'");
  for (const term of [undefined, " CAFE\u0301 %_' "]) {
    const { database, batches } = traceDatabase();
    const params = new URLSearchParams({ limit: "10", offset: "5" });
    if (term) params.set("q", term);
    const res = await send("GET", collection + "?" + params, undefined, {
      database,
    });
    expect(await res.json()).toEqual({
      data: [],
      pagination: { offset: 5, limit: 10, total: term ? 1 : 2 },
    });
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(2);
    const [page, total] = batches[0];
    const filter = (query: BoundQuery) =>
      query.sql.split(/from "categories" where /i)[1].split(/ order by /i)[0];
    expect(filter(page)).toBe(filter(total));
    expect(filter(page)).toMatch(/"deleted_at" is null/i);
    if (term)
      expect(filter(page)).toMatch(/instr\(.*"normalized_name", \?\) > 0/i);
    expect(total.values).toEqual(term ? ["cafe %_'"] : []);
    expect(page.values).toEqual([...total.values, 10, 5]);
    expect(page.sql).toMatch(
      /order by .*"normalized_name", .*"id" limit \? offset \?/i,
    );
    expect(await explain(page)).toEqual(using(byCategory));
    expect(await explain(total)).not.toEqual(using(/\bproducts\b/i));
  }
  const { database, queries } = traceDatabase();
  expect(
    (await read(await send("GET", item(id), undefined, { database })))
      .productCount,
  ).toBe(2);
  expect(
    await explain(queries.find((q) => q.sql.includes("product_count"))!),
  ).toEqual(using(byCategory));
});

test("CAT-13 creation and rename check the active key and creation reads the ordered tail", async () => {
  const { database, queries, batches } = traceDatabase();
  const { id } = await read(
    await send("POST", collection, { name: "Café" }, { database }),
    201,
  );
  await read(
    await send(
      "PATCH",
      item(id),
      { expectedVersion: 1, name: "Tea" },
      { database },
    ),
  );
  const tail = queries.find((q) => q.sql.includes("AS tailId"))!;
  expect(await explain(tail)).toEqual(using(/\bactive_category_order\b/i));
  expect(batches).toHaveLength(2);
  for (const batch of batches) {
    const unique = batch.find((q) => q.values.includes("UNIQUE_CONFLICT"))!;
    expect(await explain(unique)).toEqual(using(byName));
  }
});

test("CAT-13 membership load, menu tail, count guards and set-based unlink use indexed predicates", async () => {
  const id = await seed();
  await products(id, 128);
  const { database, queries, batches } = traceDatabase();
  expect(
    (await send("DELETE", deletion(id), undefined, { database })).status,
  ).toBe(204);
  const members = queries.find((q) => q.sql.includes("SELECT p.id,p.version"))!;
  const tail = queries.find((q) => q.sql.includes("AS tailId"))!;
  const unlink = batches[0].find((q) => q.sql.startsWith("UPDATE products"))!;
  const counts = batches[0].filter((q) =>
    q.sql.includes("count(*) FROM products"),
  );
  expect(counts).toHaveLength(2);
  for (const statement of [members, tail, unlink, ...counts]) {
    expect(await explain(statement)).toEqual(using(byCategory));
  }
  const proofs = batches[0].filter((q) => q.sql.includes("json_each"));
  expect(proofs).toHaveLength(2);
  for (const proof of proofs) {
    expect(await explain(proof)).toEqual(using(/SEARCH p .*\bid=\?/i));
  }
});
