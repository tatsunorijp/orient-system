import { expect, test } from "vitest";
import {
  beforeBatch,
  failure,
  order,
  products,
  query,
  seed,
  send,
  state,
  traceDatabase,
  uuid,
  withFault,
  item as category,
  deletion as removeCategory,
} from "./categories-fixture.ts";
import { maxTimestampMs } from "../packages/catalog/values.ts";
import {
  both,
  collection,
  create,
  deletion,
  edit,
  item,
  menu,
} from "./products-fixture.ts";

test.each(["edit", "delete", "same key", "different body"])(
  "PROD-14/15 competing %s after planning, before dispatch",
  async (mode) => {
    const p = await create();
    const key = uuid(),
      patch = {
        expectedVersion: 1,
        inventory: { stockQuantity: 0 },
        menu: { isEnabled: false },
      };
    let winner!: Response;
    const database = beforeBatch(async () => {
      winner =
        mode === "delete"
          ? await send("DELETE", deletion(p.id))
          : await send(
              "PATCH",
              item(p.id),
              mode === "same key"
                ? patch
                : { expectedVersion: 1, name: "Winner" },
              { key: mode === "edit" ? uuid() : key },
            );
    });
    const result = await send("PATCH", item(p.id), patch, { key, database });
    expect(winner.status).toBe(mode === "delete" ? 204 : 200);
    if (mode === "same key")
      expect(await result.text()).toEqual(await winner.text());
    else
      await failure(
        result,
        409,
        mode === "different body" ? "IDEMPOTENCY_CONFLICT" : "VERSION_CONFLICT",
      );
    const after = await state();
    expect(after.products[0].version).toBe(2);
    expect(after.inventory[0].stock_quantity_scaled).toBe(
      mode === "same key" ? 0 : 1001,
    );
    expect(after.menu[0].is_enabled).toBe(mode === "same key" ? 0 : 1);
    expect(after.audits).toHaveLength(2);
    expect(after.records).toHaveLength(2);
  },
);

test.each([
  "create",
  "move",
  "enable",
  "noop",
  "edit",
  "create delete",
  "edit delete",
  "noop delete",
])(
  "PROD-14 %s guards category liveness and derived display name",
  async (mode) => {
    const categoryId = await seed("Old");
    const assigned = mode !== "move";
    const p = await create({
      name: "Original",
      categoryId: assigned ? categoryId : null,
    });
    let changed!: Awaited<ReturnType<typeof state>>;
    const deleting = mode.endsWith("delete");
    const database = beforeBatch(async () => {
      const other = deleting
        ? await send("DELETE", removeCategory(categoryId))
        : await send("PATCH", category(categoryId), {
            expectedVersion: 1,
            name: "New",
          });
      expect(other.status).toBe(deleting ? 204 : 200);
      changed = await state();
    });
    const result = mode.startsWith("create")
      ? await send("POST", collection, { ...both, categoryId }, { database })
      : await send(
          "PATCH",
          item(p.id),
          {
            expectedVersion: 1,
            categoryId,
            name: mode.startsWith("noop") ? "Original" : "Updated",
            ...(mode === "enable" ? { menu, salePrice: 0 } : {}),
          },
          { database },
        );
    await failure(
      result,
      409,
      deleting && !mode.startsWith("create")
        ? "VERSION_CONFLICT"
        : "CATALOG_CONFLICT",
    );
    expect(await state()).toEqual(changed);
    expect(changed.products[0].category_id).toEqual(
      deleting || !assigned ? null : categoryId,
    );
  },
);

test.each([
  "create",
  "non-menu",
  "move",
  "re-enable",
  "tied tail",
  "revision",
  "stock",
  "availability",
  "missing row",
])("PROD-12/14 exact dependency guard for %s", async (mode) => {
  const categoryId = await seed();
  const p = await create({
    ...both,
    categoryId: mode === "move" ? null : categoryId,
    menu: { isEnabled: mode !== "re-enable" },
  });
  const [a, b] = (await products(categoryId, 2)).sort();
  await query(
    "UPDATE products SET sort_order=400 WHERE id IN (?,?)",
    a,
    b,
  ).run();
  const initial = await order();
  let changed!: Awaited<ReturnType<typeof state>>;
  const database = beforeBatch(async () => {
    if (mode === "tied tail")
      await query("UPDATE products SET sort_order=399 WHERE id=?", b).run();
    else if (mode === "stock")
      await query(
        "UPDATE product_inventory SET stock_quantity_scaled=500 WHERE product_id=?",
        p.id,
      ).run();
    else if (mode === "availability")
      await query(
        "UPDATE product_menu SET is_available=0 WHERE product_id=?",
        p.id,
      ).run();
    else if (mode === "missing row")
      await query(
        "DELETE FROM product_inventory WHERE product_id=?",
        p.id,
      ).run();
    else if (mode === "revision")
      await query("UPDATE menu_order SET order_version=order_version+1").run();
    else
      await create(
        mode === "non-menu"
          ? { name: "Other", categoryId }
          : { ...both, categoryId },
      );
    changed = await state();
  });
  const result = ["create", "non-menu", "tied tail", "revision"].includes(mode)
    ? await send(
        "POST",
        collection,
        mode === "non-menu" || mode === "tied tail"
          ? { name: "Late", categoryId }
          : { ...both, categoryId },
        { database },
      )
    : await send(
        "PATCH",
        item(p.id),
        {
          expectedVersion: 1,
          categoryId,
          menu: { isEnabled: true },
          name: "Late",
        },
        { database },
      );
  await failure(result, 409, "CATALOG_CONFLICT");
  expect(await state()).toEqual(changed);
  if (mode === "non-menu" || mode === "tied tail")
    expect(await order()).toEqual(initial);
});

test("PROD-12/16 clock regression, exact version boundaries and overflow fail before dispatch", async () => {
  const max = Number.MAX_SAFE_INTEGER;
  const p = await create();
  await query(
    "UPDATE menu_order SET last_updated_at=?,order_version=?",
    maxTimestampMs,
    max - 1,
  ).run();
  await query(
    "UPDATE products SET version=?,sort_order=? WHERE id=?",
    max - 1,
    max - 100,
    p.id,
  ).run();
  const next = await create();
  expect(next.sortOrder).toBe(max);
  expect(Date.parse(next.createdAt)).toBe(maxTimestampMs);
  expect((await order())!.order_version).toBe(max);
  await query(
    "UPDATE products SET last_updated_at=? WHERE id=?",
    maxTimestampMs,
    p.id,
  ).run();
  const final = await edit(p.id, max - 1, { description: "Last" });
  expect(final.version).toBe(max);
  expect(Date.parse(final.lastUpdatedAt)).toBe(maxTimestampMs);
  expect(await edit(p.id, max, { description: "Last" })).toEqual(final);
  const { database, batches } = traceDatabase();
  const before = await state();
  for (const [method, path, body] of [
    ["POST", collection, { name: "Overflow" }],
    ["PATCH", item(p.id), { expectedVersion: max, name: "Overflow" }],
    ["DELETE", deletion(next.id)],
  ] as const)
    await failure(
      await send(method, path, body, { database }),
      503,
      "SERVICE_UNAVAILABLE",
    );
  expect(batches).toEqual([]);
  expect(await state()).toEqual(before);
});

test("PROD-16 ignored writes and late trigger drift roll back parent, both configurations, order, audit and completion", async () => {
  const categoryId = await seed("Drinks");
  const predecessor = await create({ ...both, categoryId });
  const p = await create({ ...both, menu: { isEnabled: false } });
  const before = await state();
  const body = {
    ...both,
    categoryId,
    expectedVersion: 1,
    inventory: { stockQuantity: 0 },
    name: "Changed",
  };
  const ignored = (event: string) =>
    "BEFORE " + event + " BEGIN SELECT RAISE(IGNORE); END";
  const drift = (statement: string) =>
    "AFTER INSERT ON audit_logs BEGIN " + statement + "; END";
  for (const trigger of [
    ...[
      "UPDATE ON products",
      "UPDATE ON product_menu",
      "UPDATE ON product_inventory",
      "UPDATE ON menu_order",
      "INSERT ON audit_logs",
      "INSERT ON idempotency_records",
    ].map(ignored),
    drift("UPDATE products SET subtitle='wrong' WHERE id=NEW.resource_id"),
    drift(
      "UPDATE product_inventory SET minimum_stock_scaled=NULL WHERE product_id=NEW.resource_id",
    ),
    drift("DELETE FROM product_menu WHERE product_id=NEW.resource_id"),
    drift("UPDATE menu_order SET order_version=order_version+1"),
    drift("UPDATE categories SET name='Other' WHERE id='" + categoryId + "'"),
    drift(
      "UPDATE products SET sort_order=999 WHERE id='" + predecessor.id + "'",
    ),
    "BEFORE INSERT ON idempotency_records BEGIN SELECT RAISE(ABORT,'private failure'); END",
  ]) {
    await withFault(trigger, async () => {
      await failure(
        await send("PATCH", item(p.id), body),
        503,
        "SERVICE_UNAVAILABLE",
      );
      expect(await state()).toEqual(before);
    });
  }
  for (const trigger of [
    ignored("INSERT ON products"),
    ignored("INSERT ON product_menu"),
    ignored("INSERT ON product_inventory"),
    drift(
      "UPDATE product_menu SET is_available=1 WHERE product_id=NEW.resource_id",
    ),
  ]) {
    await withFault(trigger, async () => {
      await failure(
        await send("POST", collection, both),
        503,
        "SERVICE_UNAVAILABLE",
      );
      expect(await state()).toEqual(before);
    });
  }
  await withFault(
    drift("INSERT INTO product_menu VALUES (NEW.resource_id,0,0)"),
    async () => {
      await failure(
        await send("POST", collection, { name: "No menu" }),
        503,
        "SERVICE_UNAVAILABLE",
      );
      expect(await state()).toEqual(before);
    },
  );
  await withFault(ignored("INSERT ON idempotency_records"), async () => {
    await failure(
      await send("DELETE", deletion(predecessor.id)),
      503,
      "SERVICE_UNAVAILABLE",
    );
    expect(await state()).toEqual(before);
  });
});

test("PROD-16 invalid projected snapshot and corrupt replay fail closed before dispatch", async () => {
  const key = uuid();
  const p = await create(both, { key });
  await query(
    "UPDATE idempotency_records SET response_body='{}' WHERE key=?",
    key,
  ).run();
  await query(
    "UPDATE products SET subtitle=? WHERE id=?",
    "bad\nsubtitle",
    p.id,
  ).run();
  const before = await state();
  const { database, batches } = traceDatabase();
  await failure(
    await send("POST", collection, both, { key, database }),
    503,
    "SERVICE_UNAVAILABLE",
  );
  await failure(
    await send(
      "PATCH",
      item(p.id),
      { expectedVersion: 1, name: "New" },
      { database },
    ),
    503,
    "SERVICE_UNAVAILABLE",
  );
  await failure(await send("GET", item(p.id)), 503, "SERVICE_UNAVAILABLE");
  expect(batches).toHaveLength(0);
  expect(await state()).toEqual(before);
});
