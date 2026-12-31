import { expect, test } from "vitest";
import {
  seed,
  send,
  products,
  query,
  uuid,
  failure,
  item as category,
  deletion as categoryDeletion,
} from "./categories-fixture.ts";
import {
  both,
  create,
  deletion,
  inventory,
  item,
  list,
  menu,
  read,
} from "./products-fixture.ts";

test("PROD-04/05/06 all configuration combinations, literal name-only filters and derived statuses", async () => {
  const id = await seed("Coffee");
  const name = "Café  5%_' 茶";
  const low = await create({ ...both, name, categoryId: id });
  const zero = await create({
    ...both,
    name,
    inventory: { ...inventory, stockQuantity: 0 },
  });
  const disabled = await create({
    name: "CAFE  5%_' 茶",
    categoryId: id,
    inventory: { ...inventory, isEnabled: false, stockQuantity: 0 },
    menu: { isEnabled: false },
  });
  const none = await create({
    name: "Other",
    description: name,
    subtitle: name,
  });
  const onlyMenu = await create({ name: "Tea", salePrice: 10, menu });
  const onlyInventory = await create({
    name: "Beans",
    inventory: { ...inventory, minimumStock: 2 },
  });
  const above = await create({
    name: "A",
    inventory: { ...inventory, minimumStock: 0 },
  });
  const noMinimum = await create({
    name: "B",
    inventory: { ...inventory, minimumStock: null },
  });
  const gone = await create({ ...both, name, categoryId: id });
  expect((await send("DELETE", deletion(gone.id))).status).toBe(204);
  const all = [
    low,
    zero,
    disabled,
    none,
    onlyMenu,
    onlyInventory,
    above,
    noMinimum,
  ];
  expect(all.map((p) => p.stockStatus)).toEqual([
    "low_stock",
    "out_of_stock",
    "not_tracked",
    "not_tracked",
    "not_tracked",
    "low_stock",
    "in_stock",
    "in_stock",
  ]);
  const matches = async (
    params: Record<string, string>,
    expected: typeof all,
  ) => {
    const page = await list(params);
    expect(page.pagination).toEqual({
      offset: 0,
      limit: 25,
      total: expected.length,
    });
    expect(page.data).toHaveLength(expected.length);
    expect(page.data).toEqual(expect.arrayContaining(expected));
  };
  await matches({}, all);
  for (const q of [" CAFÉ ", "%", "_", "'", "茶", "é  5"])
    await matches({ q }, [low, zero, disabled]);
  for (const q of ["e 5", "' OR 1=1 --", "5__"]) await matches({ q }, []);
  await matches({ categoryId: id.toUpperCase() }, [low, disabled]);
  await matches({ categoryId: uuid() }, []);
  await matches({ categoryId: "uncategorized" }, [
    zero,
    none,
    onlyMenu,
    onlyInventory,
    above,
    noMinimum,
  ]);
  await matches({ status: "menu" }, [low, zero, onlyMenu]);
  await matches({ status: "not_menu" }, [
    disabled,
    none,
    onlyInventory,
    above,
    noMinimum,
  ]);
  await matches({ status: "low_stock" }, [low, onlyInventory]);
  await matches({ status: "out_of_stock" }, [zero]);
  await matches({ q: "cafe", categoryId: id, status: "menu" }, [low]);
  await matches({ q: "Tea", categoryId: id, status: "menu" }, []);
  await matches(
    { q: "cafe", categoryId: "uncategorized", status: "out_of_stock" },
    [zero],
  );
  expect(
    (await send("PATCH", category(id), { name: "Renamed", expectedVersion: 1 }))
      .status,
  ).toBe(200);
  expect(await read(await send("GET", item(low.id.toUpperCase())))).toEqual({
    ...low,
    categoryName: "Renamed",
  });
  expect((await send("DELETE", categoryDeletion(id, 2))).status).toBe(204);
  expect(await read(await send("GET", item(low.id)))).toMatchObject({
    categoryId: null,
    categoryName: null,
    version: 2,
    sortOrder: 300,
  });
  expect(await read(await send("GET", item(disabled.id)))).toMatchObject({
    categoryId: null,
    categoryName: null,
    version: 2,
    sortOrder: disabled.sortOrder,
  });
  await matches({ categoryId: id }, []);
});

test("PROD-07 tied names, exact offset pages, defaults and empty pages", async () => {
  const ids = (await products(null, 51)).sort();
  await create({ name: "A" });
  expect((await list()).data).toHaveLength(25);
  for (const [offset, limit] of [
    [0, 10],
    [10, 10],
    [25, 25],
    [0, 50],
    [50, 10],
    [Number.MAX_SAFE_INTEGER, 10],
  ]) {
    const page = await list({
      q: "tea",
      offset: String(offset),
      limit: String(limit),
    });
    expect(page.data.map((p) => p.id)).toEqual(
      ids.slice(offset, offset + limit),
    );
    expect(page.pagination).toEqual({ offset, limit, total: 51 });
  }
});

test("PROD-04 inconsistent active category pairing fails closed", async () => {
  const id = await seed();
  const [product] = await products(id, 1);
  await query("UPDATE categories SET deleted_at=100 WHERE id=?", id).run();
  for (const path of [item(product), "/api/v1/admin/products"])
    await failure(await send("GET", path), 503, "SERVICE_UNAVAILABLE");
});
