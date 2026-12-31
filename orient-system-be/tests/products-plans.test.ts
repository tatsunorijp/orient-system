import { expect, test } from "vitest";
import {
  products,
  query,
  seed,
  traceDatabase,
  send,
  type BoundQuery,
} from "./categories-fixture.ts";
import { both, create, item, list, read } from "./products-fixture.ts";

async function explain({ sql, values }: BoundQuery) {
  const { results } = await query("EXPLAIN QUERY PLAN " + sql, ...values).all<{
    detail: string;
  }>();
  return results.map((r) => r.detail).join("\n");
}
const byGroup = /SEARCH .*products_by_category.*category_id=.*deleted_at=/i;
test("PROD-07 production page and total share predicates and a batch, detail probes primary keys", async () => {
  const categoryId = await seed();
  const ids = await products(categoryId, 128);
  await products(null, 128);
  await query(
    "INSERT INTO product_menu SELECT id,1,1 FROM products WHERE sort_order%20=0",
  ).run();
  await query(
    "INSERT INTO product_inventory SELECT id,1,'kg',10,20 FROM products WHERE sort_order%30=0",
  ).run();
  const filters: Record<string, string>[] = [
    {},
    { q: " TéA " },
    { status: "menu" },
    { status: "out_of_stock" },
    { categoryId, status: "low_stock", q: "Tea" },
    { categoryId: "uncategorized", status: "not_menu" },
  ];
  for (const params of filters) {
    const { database, batches } = traceDatabase();
    await list({ ...params, offset: "10", limit: "10" }, { database });
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(2);
    const [page, total] = batches[0];
    const where = (q: BoundQuery) =>
      q.sql.split(/ where /i)[1].split(/ order by /i)[0];
    expect(where(page)).toEqual(where(total));
    expect(page.values).toEqual([...total.values, 10, 10]);
    expect(page.sql).toMatch(
      /order by .*"normalized_name", .*"id" limit \? offset \?/i,
    );
    if (params.q) {
      expect(page.sql).toMatch(/instr\(.*"normalized_name", \?\) > 0/i);
      expect(total.values).toContain("tea");
    }
    const plan = await explain(page),
      count = await explain(total);
    expect(plan).toMatch(params.categoryId ? byGroup : /active_product_name/);
    if (params.categoryId) expect(count).toMatch(byGroup);
    expect(count).not.toMatch(/categories|TEMP B-TREE/i);
  }
  const { database, queries } = traceDatabase();
  await read(await send("GET", item(ids[0]), undefined, { database }));
  const plan = await explain(
    queries.find((q) => q.sql.includes('from "products"'))!,
  );
  for (const table of [
    "products",
    "categories",
    "product_menu",
    "product_inventory",
  ])
    expect(plan).toMatch(new RegExp("SEARCH " + table + " USING INDEX"));
});

test("PROD-07/12 group tails, exact predecessor and snapshot guards, bounded real batch", async () => {
  const categoryId = await seed();
  await products(categoryId, 128);
  await query(
    "INSERT INTO product_menu SELECT id,1,1 FROM products WHERE sort_order%30=0",
  ).run();
  for (const fields of [both, { name: "Tea" }]) {
    const { database, queries, batches } = traceDatabase();
    await create({ ...fields, categoryId }, { database });
    expect(batches).toHaveLength(1);
    const batch = batches[0];
    expect(batch.length).toBeLessThanOrEqual(64);
    expect(Math.max(...batch.map((q) => q.values.length))).toBeLessThanOrEqual(
      100,
    );
    const tails = queries.filter((q) =>
      q.sql.includes("ORDER BY p.sort_order DESC"),
    );
    expect(tails).toHaveLength(3);
    for (const statement of tails) {
      const plan = await explain(statement);
      expect(plan).toMatch(byGroup);
      expect(plan).not.toMatch(/TEMP B-TREE/);
    }
    const proof = batch.find((q) =>
      q.sql.includes("LEFT JOIN product_inventory i"),
    )!;
    const plan = await explain(proof);
    for (const alias of ["p", "m", "i", "categories"])
      expect(plan).toMatch(
        new RegExp(
          "SEARCH " + alias + " (?:EXISTS )?USING (?:COVERING )?INDEX",
        ),
      );
  }
});
