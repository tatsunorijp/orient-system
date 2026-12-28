import { expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  categories,
  products,
  productInventory,
  productMenu,
} from "../packages/database/schema.ts";
import { create, db } from "./harness.ts";
import { maxScaledStock, normalizedName } from "../packages/catalog/values.ts";

const row = (name: string) => ({
  id: crypto.randomUUID(),
  name,
  normalizedName: normalizedName(name),
  sortOrder: 100,
  createdAt: new Date(100),
  lastUpdatedAt: new Date(100),
});

test("active category keys are unique, deleted names reusable and product names repeatable", async () => {
  const sql = drizzle(db);
  const first = row("Café"),
    second = row("CAFE\u0301");
  await sql.insert(categories).values(first);
  await expect(sql.insert(categories).values(second).run()).rejects.toThrow();
  await db
    .prepare(
      "UPDATE categories SET deleted_at=200,last_updated_at=200,version=2 WHERE id=?",
    )
    .bind(first.id)
    .run();
  await sql.insert(categories).values(second);
  const product = row("Soup"),
    duplicate = row("Soup");
  await sql.insert(products).values([
    {
      ...product,
      categoryId: second.id,
      salePrice: 0,
      purchasePrice: Number.MAX_SAFE_INTEGER,
    },
    duplicate,
  ]);
  expect(
    await db
      .prepare(
        "SELECT category_id, sale_price, purchase_price, version FROM products WHERE id IN (?, ?) ORDER BY category_id",
      )
      .bind(product.id, duplicate.id)
      .raw(),
  ).toEqual([
    [null, null, null, 1],
    [second.id, 0, Number.MAX_SAFE_INTEGER, 1],
  ]);
  await expect(
    db.prepare("DELETE FROM categories WHERE id=?").bind(second.id).run(),
  ).rejects.toThrow(/FOREIGN KEY/);
});

const primaryKeys = {
  categories: "id",
  products: "id",
  product_menu: "product_id",
  product_inventory: "product_id",
  media_assets: "key",
};

async function invalidUpdates(
  table: keyof typeof primaryKeys,
  changes: string[],
  id: string,
) {
  for (const change of changes) {
    const statement = db
      .prepare(`UPDATE ${table} SET ${change} WHERE ${primaryKeys[table]}=?`)
      .bind(id);
    await expect(statement.run(), change).rejects.toThrow(/constraint/i);
  }
}

test("direct inserts and updates cannot store empty lookup keys", async () => {
  for (const [table, reason] of [
    ["categories", "EMPTY_CATEGORY_NAME_KEY"],
    ["products", "EMPTY_PRODUCT_NAME_KEY"],
  ]) {
    const id = crypto.randomUUID();
    const insert = db.prepare(`INSERT INTO ${table}
      (id,name,normalized_name,sort_order,created_at,last_updated_at)
      VALUES (?,?,?,100,100,100)`);
    const update = db.prepare(
      `UPDATE ${table} SET normalized_name=? WHERE id=?`,
    );
    await expect(insert.bind(id, "Noodles", "").run()).rejects.toThrow(reason);
    await insert.bind(id, "Noodles", "noodles").run();
    for (const key of ["", "   "])
      await expect(update.bind(key, id).run()).rejects.toThrow(reason);
  }
});

test("raw entity writes enforce storage class, price ranges, timestamps and image pairs", async () => {
  const sql = drizzle(db);
  const product = row("Rice"),
    category = row("Lunch");
  await sql.insert(products).values(product);
  await sql.insert(categories).values(category);
  for (const [table, id] of [
    ["categories", category.id],
    ["products", product.id],
  ] as const) {
    await invalidUpdates(
      table,
      [
        "name='  '",
        "name=' padded'",
        "version=0",
        "version=1.1",
        "version=9007199254740992",
        "sort_order=-1",
        "sort_order=1.5",
        "sort_order='bad'",
        "sort_order=9007199254740992",
        "created_at=-1",
        "created_at=1.2",
        "last_updated_at=99",
        "last_updated_at=101,version=1",
        "version=2,last_updated_at=253402300800000",
        "deleted_at=99",
        "deleted_at=101,last_updated_at=100",
        "deleted_at='bad'",
      ],
      id,
    );
  }
  await invalidUpdates(
    "products",
    [
      "category_id='missing'",
      "image_url='https://example.com/file'",
      "image_key='missing',image_url='https://example.com/file'",
      ...["sale_price", "purchase_price"].flatMap((field) =>
        ["-1", "0.1", "'free'", "9007199254740992"].map(
          (value) => field + "=" + value,
        ),
      ),
    ],
    product.id,
  );
});

test("one independent configuration per product with exact stock, valid flags and restrictive references", async () => {
  const sql = drizzle(db);
  const item = { ...row("Tea"), salePrice: 0 };
  await sql.insert(products).values(item);
  const menu = { productId: item.id, isEnabled: true };
  const stock = {
    productId: item.id,
    isEnabled: false,
    unit: "kg" as const,
    stockQuantityScaled: 1001,
    minimumStockScaled: maxScaledStock,
  };
  await sql.insert(productMenu).values(menu);
  await sql.insert(productInventory).values(stock);
  expect(
    await sql
      .select()
      .from(productMenu)
      .where(eq(productMenu.productId, item.id)),
  ).toEqual([{ ...menu, isAvailable: true }]);
  expect(
    await sql
      .select()
      .from(productInventory)
      .where(eq(productInventory.productId, item.id)),
  ).toEqual([stock]);
  await expect(
    sql.insert(productInventory).values(stock).run(),
  ).rejects.toThrow();
  await expect(sql.insert(productMenu).values(menu).run()).rejects.toThrow();
  await expect(
    db.prepare("DELETE FROM products WHERE id=?").bind(item.id).run(),
  ).rejects.toThrow(/FOREIGN KEY/);
  for (const table of ["product_menu", "product_inventory"] as const) {
    await invalidUpdates(
      table,
      ["is_enabled=2", "is_enabled=0.5", "product_id='missing'"],
      item.id,
    );
  }
  await invalidUpdates(
    "product_menu",
    ["is_available=-1", "is_available='true'"],
    item.id,
  );
  await invalidUpdates(
    "product_inventory",
    [
      "unit='box'",
      "unit='unit'",
      "unit='pair',stock_quantity_scaled=1000,minimum_stock_scaled=1",
      "stock_quantity_scaled=NULL",
      ...["stock_quantity_scaled", "minimum_stock_scaled"].flatMap((field) =>
        ["-1", "1.1", "'bad'", String(maxScaledStock + 1)].map(
          (value) => field + "=" + value,
        ),
      ),
    ],
    item.id,
  );
  await db
    .prepare(
      "UPDATE product_inventory SET unit='pair',stock_quantity_scaled=0,minimum_stock_scaled=NULL WHERE product_id=?",
    )
    .bind(item.id)
    .run();
});

test("media uses a staff profile and deletion cannot cascade through historical references", async () => {
  const { id: profile } = await create("media-" + crypto.randomUUID(), "owner");
  const key = crypto.randomUUID();
  const product = row("Milk");
  await db
    .prepare("INSERT INTO media_assets VALUES (?,'image/png',2097152,?,100)")
    .bind(key, profile)
    .run();
  await expect(
    db
      .prepare(
        "UPDATE media_assets SET created_by_user_id=(SELECT auth_subject FROM staff_users WHERE id=?) WHERE key=?",
      )
      .bind(profile, key)
      .run(),
  ).rejects.toThrow(/FOREIGN KEY/);
  await invalidUpdates(
    "media_assets",
    [
      "key='../file'",
      "content_type='image/gif'",
      "size_bytes=0",
      "size_bytes=2097153",
      "size_bytes=1.5",
      "created_at=-1",
    ],
    key,
  );
  await drizzle(db)
    .insert(products)
    .values({
      ...product,
      imageKey: key,
      imageUrl: "https://example.com/" + key,
      deletedAt: new Date(200),
      lastUpdatedAt: new Date(200),
      version: 2,
    });
  await expect(
    db
      .prepare("UPDATE products SET image_url=NULL WHERE id=?")
      .bind(product.id)
      .run(),
  ).rejects.toThrow(/paired_image/);
  await expect(
    db.prepare("DELETE FROM staff_users WHERE id=?").bind(profile).run(),
  ).rejects.toThrow(/FOREIGN KEY/);
  await expect(
    db.prepare("DELETE FROM media_assets WHERE key=?").bind(key).run(),
  ).rejects.toThrow(/FOREIGN KEY/);
});
