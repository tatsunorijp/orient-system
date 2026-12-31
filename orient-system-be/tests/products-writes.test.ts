import { expect, test } from "vitest";
import {
  admin,
  failure,
  order,
  query,
  seed,
  send,
  state,
  uuid,
  item as category,
  read as readCategory,
  deletion as categoryDeletion,
} from "./categories-fixture.ts";
import {
  both,
  collection,
  create,
  deletion,
  edit,
  inventory,
  item,
  menu,
  read,
} from "./products-fixture.ts";

test("PROD-04/08/11 defaults, full projection, exact storage and effective changes", async () => {
  const first = await create({ name: "  Café " });
  expect(first).toEqual({
    id: expect.any(String),
    name: "Café",
    description: null,
    subtitle: null,
    categoryId: null,
    categoryName: null,
    imageKey: null,
    imageUrl: null,
    purchasePrice: null,
    salePrice: null,
    menu: null,
    inventory: null,
    stockStatus: "not_tracked",
    sortOrder: 100,
    version: 1,
    createdAt: first.lastUpdatedAt,
    lastUpdatedAt: first.lastUpdatedAt,
  });
  expect(await read(await send("GET", item(first.id)))).toEqual(first);
  const id = await seed("Drinks");
  const full = await create({
    ...both,
    categoryId: id,
    subtitle: "  Fresh ",
    description: " Hot  ",
  });
  expect(full).toMatchObject({
    ...both,
    subtitle: "Fresh",
    description: "Hot",
    categoryName: "Drinks",
    categoryId: id,
    stockStatus: "low_stock",
    version: 1,
  });
  expect(await read(await send("GET", item(full.id)))).toEqual(full);
  const before = await state();
  expect(before.inventory).toEqual([
    {
      product_id: full.id,
      is_enabled: 1,
      unit: "kg",
      stock_quantity_scaled: 1001,
      minimum_stock_scaled: 1001,
    },
  ]);
  expect(before.products[1]).toMatchObject({
    normalized_name: "cafe",
    sale_price: 0,
    created_at: Date.parse(full.createdAt),
  });
  expect(before.audits[1]).toMatchObject({
    actor_user_id: admin.id,
    action: "product.created",
    resource_id: full.id,
  });
  expect(before.records[1]).toMatchObject({
    operation: "catalog.product.create.v1",
    response_status: 201,
  });
  expect(JSON.parse(String(before.records[1].response_body))).toEqual({
    data: full,
  });
  const key = uuid();
  const noop = { ...both, subtitle: " Fresh", categoryId: id, imageKey: null };
  expect(await edit(full.id, 1, noop, { key })).toEqual(full);
  expect(await edit(full.id, 1, noop, { key })).toEqual(full);
  const after = await state();
  expect(after.records).toHaveLength(3);
  expect({ ...after, records: before.records }).toEqual(before);
  const changed = await edit(full.id, 1, {
    name: "Cafe",
    description: " ",
    subtitle: null,
    inventory: { stockQuantity: 0.1 },
    menu: { isAvailable: true },
    purchasePrice: 0,
  });
  expect(changed).toEqual({
    ...full,
    name: "Cafe",
    description: null,
    subtitle: null,
    inventory: { ...inventory, stockQuantity: 0.1 },
    menu: { ...menu, isAvailable: true },
    purchasePrice: 0,
    version: 2,
    lastUpdatedAt: changed.lastUpdatedAt,
  });
  expect(Date.parse(changed.lastUpdatedAt)).toBeGreaterThanOrEqual(
    Date.parse(full.lastUpdatedAt),
  );
  expect((await state()).inventory[0].stock_quantity_scaled).toBe(100);
  expect((await state()).revision).toEqual(before.revision);
  await failure(
    await send("PATCH", item(full.id), { expectedVersion: 1, name: "Cafe" }),
    409,
    "VERSION_CONFLICT",
  );
  expect((await state()).audits.map((a) => a.action)).toEqual([
    "product.created",
    "product.created",
    "product.updated",
  ]);
});

test("PROD-09/10 first configuration, partial merges, explicit unit changes and disabled values", async () => {
  const { id } = await create({ name: "Rice", purchasePrice: 0 });
  const invalid = async (expectedVersion: number, patch: object) =>
    failure(
      await send("PATCH", item(id), { expectedVersion, ...patch }),
      422,
      "VALIDATION_ERROR",
    );
  for (const fields of [
    { inventory: { unit: "kg", stockQuantity: 2 } },
    { inventory: { isEnabled: false, unit: "kg" } },
    { inventory: { isEnabled: true, stockQuantity: 1 } },
    { menu: { isAvailable: false } },
    { menu },
  ])
    await invalid(1, fields);
  expect((await edit(id, 1, { menu: null, inventory: null })).version).toBe(1);
  const configured = await edit(id, 1, {
    inventory: { isEnabled: true, unit: "unit", stockQuantity: 3 },
    menu: { isEnabled: true },
    salePrice: 0,
  });
  expect(configured).toMatchObject({
    menu: { isEnabled: true, isAvailable: true },
    inventory: {
      isEnabled: true,
      stockQuantity: 3,
      minimumStock: null,
      unit: "unit",
    },
    stockStatus: "in_stock",
  });
  const before = await state();
  for (const fields of [
    { menu: null },
    { inventory: null },
    { salePrice: null },
    { inventory: { minimumStock: 1.001 } },
    { inventory: { stockQuantity: 1.001 } },
    { inventory: { unit: "kg", stockQuantity: 1 } },
    { inventory: { unit: "kg", minimumStock: 0 } },
    { inventory: { unit: "kg", stockQuantity: 0.1, minimumStock: null } },
  ])
    await invalid(2, fields);
  expect(await state()).toEqual(before);
  const disabled = await edit(id, 2, {
    inventory: { ...inventory, isEnabled: false },
    purchasePrice: null,
    menu: { isEnabled: false, isAvailable: false },
    salePrice: null,
  });
  expect(disabled).toMatchObject({
    purchasePrice: null,
    salePrice: null,
    inventory: { ...inventory, isEnabled: false },
    stockStatus: "not_tracked",
  });
  await invalid(3, { menu: { isEnabled: true } });
  const enabled = await edit(id, 3, {
    inventory: { isEnabled: true },
    menu: { isEnabled: true },
    salePrice: Number.MAX_SAFE_INTEGER,
  });
  expect(enabled).toMatchObject({
    inventory,
    menu,
    stockStatus: "low_stock",
    salePrice: Number.MAX_SAFE_INTEGER,
  });
  let version = 4;
  for (const unit of ["g", "l", "ml", "pair", "unit"]) {
    const stockQuantity = ["unit", "pair"].includes(unit) ? 2 : 0.1;
    const next = await edit(id, version++, {
      inventory: { unit, stockQuantity, minimumStock: null },
    });
    expect(next.inventory).toEqual({
      isEnabled: true,
      unit,
      stockQuantity,
      minimumStock: null,
    });
    expect(await read(await send("GET", item(id)))).toEqual(next);
  }
});

test("PROD-08/09/10 invalid prices, references and quantities fail without effects", async () => {
  const categoryId = await seed();
  expect((await send("DELETE", categoryDeletion(categoryId))).status).toBe(204);
  const { id } = await create({ name: "Tea" });
  const before = await state();
  for (const fields of [
    { categoryId },
    { categoryId: uuid() },
    { menu },
    { salePrice: null, menu },
    { salePrice: -1 },
    { salePrice: 0.01 },
    { salePrice: "10" },
    { purchasePrice: -1 },
    { purchasePrice: Number.MAX_SAFE_INTEGER + 1 },
    { purchasePrice: false },
    ...[0.0001, -1, 2 ** 43 + 1, "1", null].map((stockQuantity) => ({
      inventory: { ...inventory, stockQuantity },
    })),
    { inventory: { ...inventory, unit: "pair" } },
    { inventory: { ...inventory, unit: "unit", stockQuantity: 1 } },
  ]) {
    await failure(
      await send("POST", collection, { name: "Tea", ...fields }),
      422,
      "VALIDATION_ERROR",
    );
    await failure(
      await send("PATCH", item(id), { expectedVersion: 1, ...fields }),
      422,
      "VALIDATION_ERROR",
    );
  }
  expect(await state()).toEqual(before);
  const max = await edit(id, 1, {
    purchasePrice: Number.MAX_SAFE_INTEGER,
    inventory: { ...inventory, stockQuantity: 2 ** 43 },
  });
  expect(await read(await send("GET", item(id)))).toEqual(max);
});

test("PROD-12/13 append to the appropriate sequence, bump once per structural change and preserve history", async () => {
  const a = await seed("A"),
    b = await seed("B");
  const initial = (await order())!.order_version;
  const revision = async (n: number) =>
    expect((await order())!.order_version).toBe(initial + n);
  const count = async (id: string) =>
    (await readCategory(await send("GET", category(id)))).productCount;
  const one = await create({ ...both, categoryId: a });
  const two = await create({
    name: "Two",
    categoryId: a,
    menu: { isEnabled: false },
  });
  const three = await create({ ...both, categoryId: a });
  const other = await create({ name: "Other", categoryId: b });
  expect([one, two, three, other].map((p) => p.sortOrder)).toEqual([
    100, 200, 200, 100,
  ]);
  await revision(2);
  expect(await count(a)).toBe(3);
  expect((await edit(two.id, 1, { categoryId: b })).sortOrder).toBe(200);
  await revision(2);
  expect(
    (
      await edit(two.id, 2, {
        menu: { isEnabled: true },
        salePrice: 0,
        categoryId: a,
      })
    ).sortOrder,
  ).toBe(300);
  await revision(3);
  expect(
    (await edit(two.id, 3, { menu: { isEnabled: false } })).sortOrder,
  ).toBe(300);
  await revision(4);
  expect((await edit(one.id, 1, { categoryId: null })).sortOrder).toBe(100);
  await revision(5);
  expect((await edit(three.id, 1, { categoryId: null })).sortOrder).toBe(200);
  await revision(6);
  expect(
    (await edit(one.id, 2, { menu: { isEnabled: false }, categoryId: b }))
      .sortOrder,
  ).toBe(200);
  await revision(7);
  expect((await edit(two.id, 4, { menu: { isEnabled: true } })).sortOrder).toBe(
    100,
  );
  await revision(8);
  expect(await count(a)).toBe(1);
  const before = await state();
  const key = uuid();
  const remove = () => send("DELETE", deletion(two.id, 5), undefined, { key });
  for (const res of [await remove(), await remove()]) {
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(res.headers.has("Content-Type")).toBe(false);
  }
  await revision(9);
  expect(await count(a)).toBe(0);
  const after = await state();
  const historical = after.products[1];
  expect(historical).toEqual({
    ...before.products[1],
    version: 6,
    deleted_at: historical.last_updated_at,
    last_updated_at: historical.last_updated_at,
  });
  expect(after.menu).toEqual(before.menu);
  expect(after.inventory).toEqual(before.inventory);
  expect(after.records.at(-1)).toMatchObject({
    response_status: 204,
    response_body: null,
  });
  expect(after.audits.at(-1)).toMatchObject({
    resource_id: two.id,
    action: "product.deleted",
  });
  await failure(await send("DELETE", deletion(two.id, 5)), 404, "NOT_FOUND");
  await failure(await send("GET", item(two.id)), 404, "NOT_FOUND");
  await failure(
    await send("PATCH", item(two.id), { expectedVersion: 6, name: "X" }),
    404,
    "NOT_FOUND",
  );
  await failure(
    await send("DELETE", deletion(one.id)),
    409,
    "VERSION_CONFLICT",
  );
  expect((await send("DELETE", deletion(one.id, 3))).status).toBe(204);
  expect((await send("DELETE", deletion(other.id))).status).toBe(204);
  await revision(9);
  expect((await send("DELETE", categoryDeletion(a))).status).toBe(204);
  expect((await state()).products[1]).toEqual(historical);
});

test("PROD-17 existing media survives omission and deletion, association and clearing are deferred", async () => {
  const { id } = await create();
  const imageKey = uuid(),
    imageUrl = "https://example.com/" + imageKey;
  await query(
    "INSERT INTO media_assets VALUES (?,'image/png',50,?,100)",
    imageKey,
    admin.id,
  ).run();
  await query(
    "UPDATE products SET image_key=?,image_url=? WHERE id=?",
    imageKey,
    imageUrl,
    id,
  ).run();
  const before = await state();
  expect(await read(await send("GET", item(id)))).toMatchObject({
    imageKey,
    imageUrl,
  });
  for (const fields of [{ imageKey }, { imageKey: uuid() }, { imageUrl }]) {
    await failure(
      await send("POST", collection, { name: "Tea", ...fields }),
      422,
      "VALIDATION_ERROR",
    );
    await failure(
      await send("PATCH", item(id), { expectedVersion: 1, ...fields }),
      422,
      "VALIDATION_ERROR",
    );
  }
  await failure(
    await send("PATCH", item(id), { expectedVersion: 1, imageKey: null }),
    422,
    "VALIDATION_ERROR",
  );
  expect(await state()).toEqual(before);
  expect(await edit(id, 1, { name: "New" })).toMatchObject({
    imageKey,
    imageUrl,
  });
  expect((await send("DELETE", deletion(id, 2))).status).toBe(204);
  const after = await state();
  expect(after.products[0]).toMatchObject({
    image_key: imageKey,
    image_url: imageUrl,
  });
  expect(after.inventory).toEqual(before.inventory);
  expect(after.menu).toEqual(before.menu);
});
