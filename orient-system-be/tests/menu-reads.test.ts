import { expect, test } from "vitest";
import { publiclyVisible } from "../apps/api/src/modules/catalog/domain/product.ts";
import { createApp } from "../apps/api/src/app.ts";
import type { Bindings } from "../apps/api/src/env.ts";
import { api, env, db, migrate, server } from "./harness.ts";
import {
  query,
  send,
  seed,
  products,
  uuid,
  traceDatabase,
  failure,
  admin,
} from "./categories-fixture.ts";
import { create, edit, both, deletion, inventory } from "./products-fixture.ts";
import {
  asset,
  upload,
  published,
  call,
  png,
  intercept,
} from "./media-fixture.ts";
import { menu, publicPath, snapshot, visible, sample } from "./menu-fixture.ts";

test("MENU-02/03 full counts and DTOs, virtual group last, deterministic ties and strict visible subsets", async () => {
  const [a, b] = [await seed("Z", 40, "Special"), await seed("A", 40)].sort();
  const empty = await seed("Empty", 50);
  const hidden = await seed("Hidden", 60);
  const image = await asset(await upload());
  const common = {
    ...both,
    menu: { isEnabled: true },
    imageKey: image.key,
    subtitle: "Leaf",
    description: "Green",
  };
  const free = await create({ ...common, categoryId: a });
  const next = await create({ ...common, categoryId: a, inventory: null });
  const sold = await create({
    ...common,
    categoryId: b,
    inventory: { ...inventory, stockQuantity: 0 },
  });
  const manual = await create({ ...both, categoryId: hidden });
  const loose = await create({
    ...common,
    inventory: { ...inventory, isEnabled: false, stockQuantity: 0 },
  });
  await create({ name: "Other", categoryId: a });
  await create({ ...common, categoryId: a, menu: { isEnabled: false } });
  const deleted = await create({ ...common, categoryId: a });
  expect((await send("DELETE", deletion(deleted.id))).status).toBe(204);
  await query("UPDATE products SET sort_order=0 WHERE category_id=?", a).run();
  const pair = [free, next].sort((x, y) => (x.id < y.id ? -1 : 1));
  const expected = [
    ...pair.map((p) => ({ ...p, sortOrder: 0 })),
    sold,
    manual,
    loose,
  ];
  const trace = traceDatabase();
  const data = await snapshot(trace);
  expect(trace.batches.map((batch) => batch.length)).toEqual([3]);
  expect(data.orderVersion).toBe(8);
  expect(data.categories.map((c) => [c.id, c.productCount])).toEqual([
    [a, 4],
    [b, 1],
    [empty, 0],
    [hidden, 1],
  ]);
  expect(data.products).toEqual(expected);
  expect(data.products.map((p) => p.stockStatus)).toContain("out_of_stock");
  expect(data.products.map((p) => p.stockStatus)).toContain("low_stock");
  const first = data.categories[0];
  const result = await visible();
  expect(result).toEqual({
    currency: "PYG",
    categories: [{ id: a, name: first.name, description: first.description }],
    products: [...pair, loose].map(
      ({
        id,
        categoryId,
        name,
        subtitle,
        description,
        imageUrl,
        salePrice,
      }) => ({
        id,
        categoryId,
        name,
        subtitle,
        description,
        imageUrl,
        salePrice,
      }),
    ),
  });
  const bucket = new Proxy(env.MEDIA, {
    get() {
      throw new Error("Unexpected R2 access");
    },
  });
  for (const path of [menu, publicPath])
    expect((await call("GET", path, undefined, { bucket })).status).toBe(200);
});

test("MENU-02 D1 batch remains coherent if an append commits before projection", async () => {
  const a = await seed();
  let batches = 0;
  const database = intercept(db, {
    async batch<T>(statements: D1PreparedStatement[]) {
      batches++;
      const results = await db.batch<T>(statements);
      await create({ ...both, categoryId: a });
      return results;
    },
  });
  const previous = await snapshot({ database });
  expect(batches).toBe(1);
  expect(previous).toMatchObject({
    orderVersion: 1,
    categories: [{ id: a, productCount: 0 }],
    products: [],
  });
  expect(await snapshot()).toMatchObject({
    orderVersion: 2,
    categories: [{ id: a, productCount: 1 }],
    products: [{ categoryId: a }],
  });
});

test("MENU-02/03 contradictory references and absent singleton fail closed", async () => {
  const { a } = await sample();
  await query("UPDATE categories SET deleted_at=100 WHERE id=?", a).run();
  for (const path of [menu, publicPath])
    await failure(await send("GET", path), 503, "SERVICE_UNAVAILABLE");
  const trigger = await query(
    "SELECT sql FROM sqlite_master WHERE name='preserve_menu_order'",
  ).first<string>("sql");
  await query("DROP TRIGGER preserve_menu_order").run();
  try {
    await query("DELETE FROM menu_order").run();
    await failure(await send("GET", menu), 503, "SERVICE_UNAVAILABLE");
  } finally {
    await query(
      "INSERT INTO menu_order(id,order_version,last_updated_at) VALUES (1,1,100)",
    ).run();
    await query(trigger!).run();
  }
});

test("MENU-03 visibility matrix agrees with domain policy for all 128 combinations", async () => {
  const ids = await products(null, 128);
  const expected: string[] = [];
  const menus = [
    null,
    { isEnabled: false, isAvailable: true },
    { isEnabled: true, isAvailable: false },
    { isEnabled: true, isAvailable: true },
  ];
  const inventories = [
    null,
    { ...inventory, isEnabled: false, stockQuantity: 0 },
    { ...inventory, stockQuantity: 0 },
    inventory,
  ] as const;
  const changes: D1PreparedStatement[] = [];
  let index = 0;
  for (const deletedAt of [null, new Date(100)])
    for (const salePrice of [null, 0, 1, 500])
      for (const menu of menus)
        for (const held of inventories) {
          const id = ids[index++];
          const stock = held && { ...held, unit: "kg" as const };
          if (publiclyVisible({ deletedAt, salePrice, menu, inventory: stock }))
            expected.push(id);
          changes.push(
            query(
              "UPDATE products SET deleted_at=?,sale_price=? WHERE id=?",
              deletedAt?.getTime() ?? null,
              salePrice,
              id,
            ),
          );
          if (menu)
            changes.push(
              query(
                "INSERT INTO product_menu VALUES(?,?,?)",
                id,
                Number(menu.isEnabled),
                Number(menu.isAvailable),
              ),
            );
          if (stock)
            changes.push(
              query(
                "INSERT INTO product_inventory VALUES(?,?,'kg',?,1001)",
                id,
                Number(stock.isEnabled),
                stock.stockQuantity ? 1001 : 0,
              ),
            );
        }
  for (let i = 0; i < changes.length; i += 50)
    await db.batch(changes.slice(i, i + 50));
  expect((await visible()).products.map((p) => p.id)).toEqual(expected);
});

test("MENU-03 real private image stays published only while a visible reference exists", async () => {
  const { key, url } = await asset(await upload());
  let first = await create({
    ...both,
    imageKey: key,
    menu: { isEnabled: true },
  });
  const second = await create({ ...both, imageKey: key });
  async function verify(...ids: string[]) {
    const result = await visible();
    expect(result.products.map((row) => [row.id, row.imageUrl])).toEqual(
      ids.map((id) => [id, url]),
    );
    const media = await call("GET", published(key), undefined, { cookie: "" });
    if (!ids.length) await failure(media, 404, "NOT_FOUND");
    else {
      expect(media.status).toBe(200);
      expect(new Uint8Array(await media.arrayBuffer())).toEqual(png);
    }
  }
  await verify(first.id);
  for (const patch of [
    { inventory: { stockQuantity: 0 } },
    { inventory: { stockQuantity: 1 } },
    { menu: { isAvailable: false } },
    { inventory: { stockQuantity: 2 } },
    { menu: { isAvailable: true } },
    { menu: { isEnabled: false } },
  ]) {
    first = await edit(first.id, first.version, patch);
    await verify(
      ...(publiclyVisible({ ...first, deletedAt: null }) ? [first.id] : []),
    );
  }
  await edit(second.id, 1, { menu: { isAvailable: true } });
  await verify(second.id);
  await query(
    "UPDATE products SET sale_price=NULL WHERE id=?",
    second.id,
  ).run();
  await verify();
  await query(
    "UPDATE products SET sale_price=0,image_url='https://bad.example/private' WHERE id=?",
    second.id,
  ).run();
  await failure(await send("GET", publicPath), 503, "SERVICE_UNAVAILABLE");
});

test("MENU-04 PYG and USD are installation-owned with no conversion or secret fallback", async () => {
  const worker = server.getWorker<Bindings>("other");
  const other = await worker.getEnv();
  await migrate(other.DB);
  const id = uuid();
  await other.DB.batch([
    other.DB.prepare(
      "INSERT INTO products(id,name,normalized_name,sort_order,sale_price,created_at,last_updated_at) VALUES(?,'Tea','tea',1,2345,1,1)",
    ).bind(id),
    other.DB.prepare("INSERT INTO product_menu VALUES(?,1,1)").bind(id),
  ]);
  const res = await worker.fetch(other.API_ORIGIN + publicPath, {
    headers: { cookie: admin.cookie },
  });
  expect(await res.json()).toMatchObject({
    data: { currency: "USD", products: [{ id, salePrice: 2345 }] },
  });
  expect(await visible()).toEqual({
    currency: "PYG",
    categories: [],
    products: [],
  });
  for (const CURRENCY of ["", "pyg", " USD", "AAA", undefined]) {
    const trace = traceDatabase();
    const res = await createApp().request(
      api + publicPath,
      {},
      { ...env, CURRENCY, DB: trace.database },
    );
    await failure(res, 503, "SERVICE_UNAVAILABLE");
    expect(trace.queries).toHaveLength(0);
  }
});
