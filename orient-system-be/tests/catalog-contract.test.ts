import { expect, test } from "vitest";
import { z } from "zod";
import * as catalog from "../packages/contracts/catalog.ts";
import { stockStatuses } from "../packages/catalog/values.ts";
import {
  CatalogError,
  mergeConfiguration,
} from "../apps/api/src/modules/catalog/domain/product.ts";

const id = crypto.randomUUID(),
  categoryId = crypto.randomUUID();
const max = Number.MAX_SAFE_INTEGER;
const menu = { isEnabled: true, isAvailable: false };
const inventory = {
  isEnabled: true,
  unit: "kg",
  stockQuantity: 1.001,
  minimumStock: 2,
};
const imageUrl = "https://media.example.com/asset";
const dates = {
  createdAt: "2026-01-01T00:00:00.000Z",
  lastUpdatedAt: "2026-01-01T00:00:00.000Z",
};
const category = {
  id: categoryId,
  name: "Meals",
  description: null,
  version: 1,
  sortOrder: 100,
  productCount: 0,
  ...dates,
};
const product = {
  id,
  name: "Soup",
  description: null,
  subtitle: null,
  purchasePrice: max,
  salePrice: 0,
  imageKey: "asset",
  imageUrl,
  categoryId: null,
  categoryName: null,
  menu,
  inventory,
  stockStatus: "low_stock",
  version: 1,
  sortOrder: 0,
  ...dates,
};
const pagination = { offset: 0, limit: 25, total: 1 };

function rejects(schema: z.ZodType, ...inputs: unknown[]) {
  for (const input of inputs)
    expect(schema.safeParse(input).success, JSON.stringify(input)).toBe(false);
}

test("create supports neither, either or both features with independent defaults", () => {
  const base = catalog.createProductInput.parse({ name: " Soup " });
  expect(base).toEqual({
    name: "Soup",
    description: null,
    subtitle: null,
    categoryId: null,
    imageKey: null,
    purchasePrice: null,
    salePrice: null,
    menu: null,
    inventory: null,
  });
  expect(
    catalog.createProductInput.parse({ ...base, menu: null, inventory: null }),
  ).toEqual(base);
  expect(
    catalog.createProductInput.parse({
      name: "Soup",
      menu: { isEnabled: true },
      salePrice: 0,
    }),
  ).toEqual({
    ...base,
    menu: { isEnabled: true, isAvailable: true },
    salePrice: 0,
  });
  expect(
    catalog.createProductInput.parse({
      name: "Soup",
      inventory: { isEnabled: false, unit: "pair", stockQuantity: 0 },
    }),
  ).toEqual({
    ...base,
    inventory: {
      isEnabled: false,
      unit: "pair",
      stockQuantity: 0,
      minimumStock: null,
    },
  });
  const both = {
    ...base,
    menu,
    inventory,
    purchasePrice: 0,
    salePrice: max,
    imageKey: "asset",
    categoryId,
  };
  expect(catalog.createProductInput.parse(both)).toEqual(both);
  expect(
    catalog.createProductInput.parse({ ...base, menu: { isEnabled: false } })
      .salePrice,
  ).toBeNull();
  rejects(
    catalog.createProductInput,
    { name: "Soup", menu },
    { ...base, menu },
    { name: "Soup", menu: { isEnabled: "false" } },
    { name: "Soup", categoryId: "unknown" },
  );
  for (const field of ["purchasePrice", "salePrice"])
    for (const value of [-1, 1.1, max + 1, NaN, Infinity, "0"])
      rejects(catalog.createProductInput, { name: "Soup", [field]: value });
});

test("normalize nullable text, trim before UTF-16 limits and keep multiline descriptions", () => {
  const name = "🍲".repeat(50);
  expect(catalog.createCategoryInput.parse({ name: " " + name + " " })).toEqual(
    { name, description: null },
  );
  expect(
    catalog.createCategoryInput.parse({ name: " Café ", description: "   " }),
  ).toEqual({ name: "Café", description: null });
  expect(
    catalog.createProductInput.parse({
      name: " Soup ",
      subtitle: "  ",
      description: " A\nB ",
    }),
  ).toMatchObject({ name: "Soup", subtitle: null, description: "A\nB" });
  expect(
    catalog.createProductInput.parse({
      name,
      subtitle: "x".repeat(150),
      description: "y".repeat(1000),
    }).name,
  ).toBe(name);
  for (const input of [
    { name: " " },
    { name: name + "x" },
    { name: null },
    { name: "M\u0000iso" },
    { name: "A\nB" },
    { name, description: "x".repeat(1001) },
  ]) {
    rejects(catalog.createProductInput, input);
    rejects(catalog.createCategoryInput, input);
  }
  rejects(catalog.categoriesQuery, { q: "🍲".repeat(501) });
  rejects(catalog.productsQuery, { q: name + "x" });
  rejects(
    catalog.createProductInput,
    { name, subtitle: "🍲".repeat(76) },
    { name, description: "🍲".repeat(501) },
  );
  rejects(
    catalog.createProductInput,
    { name, subtitle: "a\tb" },
    { name, subtitle: "x".repeat(151) },
  );
});

test("Catalog text and searches reject unpaired UTF-16 surrogates", () => {
  for (const text of [
    "\uD800",
    "\uDC00",
    "T\uD800ea",
    "Tea\uDC00",
    "\uDC00\uD800",
  ]) {
    for (const field of ["name", "subtitle", "description"]) {
      const create = { name: "Tea", [field]: text };
      const patch = { expectedVersion: 1, [field]: text };
      rejects(catalog.createProductInput, create);
      rejects(catalog.updateProductInput, patch);
      rejects(catalog.productResponse, { data: { ...product, [field]: text } });
      if (field !== "subtitle") {
        rejects(catalog.createCategoryInput, create);
        rejects(catalog.updateCategoryInput, patch);
        rejects(catalog.categoryResponse, {
          data: { ...category, [field]: text },
        });
      }
    }
    rejects(catalog.productsQuery, { q: text });
    rejects(catalog.categoriesQuery, { q: text });
  }
});

test("names and supplied searches need a nonempty Unicode lookup key", () => {
  for (const name of ["\u0301", "\u1ab0\u0308", " \u0301 \u2003 \u0300 "]) {
    rejects(catalog.createProductInput, { name });
    rejects(catalog.createCategoryInput, { name });
    rejects(catalog.updateProductInput, { name, expectedVersion: 1 });
    rejects(catalog.updateCategoryInput, { name, expectedVersion: 1 });
    rejects(catalog.productDTO, { ...product, name });
    rejects(catalog.categoryDTO, { ...category, name });
    rejects(catalog.productsQuery, { q: name });
    rejects(catalog.categoriesQuery, { q: name });
  }
  for (const name of ["Café", "Cafe\u0301", "寿司", "อาหาร", "🍲"]) {
    expect(catalog.createProductInput.parse({ name }).name).toBe(name);
    expect(catalog.createCategoryInput.parse({ name }).name).toBe(name);
    for (const query of [catalog.productsQuery, catalog.categoriesQuery])
      expect(query.parse({ q: name }).q).toBe(name);
  }
});

test("strict writes reject legacy, server-owned and nested unknown fields", () => {
  for (const field of [
    "id",
    "tenantId",
    "categoryName",
    "productCount",
    "stockStatus",
    "sortOrder",
    "imageUrl",
    "version",
    "createdAt",
    "lastUpdatedAt",
    "deletedAt",
    "isActive",
    "isAvailable",
    "unitsPerServing",
    "price",
    "type",
  ]) {
    const input = { name: "Soup", [field]: 1 };
    rejects(catalog.createProductInput, input);
    rejects(catalog.updateProductInput, { ...input, expectedVersion: 1 });
    rejects(catalog.createCategoryInput, input);
    rejects(catalog.updateCategoryInput, { ...input, expectedVersion: 1 });
  }
  for (const changes of [
    { menu: { ...menu, salePrice: 0 } },
    { inventory: { ...inventory, productId: id } },
  ]) {
    rejects(catalog.createProductInput, {
      name: "Soup",
      salePrice: 0,
      ...changes,
    });
    rejects(catalog.updateProductInput, { expectedVersion: 1, ...changes });
  }
});

test("inventory requires explicit fields and exact valid quantities even when disabled", () => {
  const disabled = { isEnabled: false, unit: "unit", stockQuantity: 0 };
  rejects(
    catalog.createInventoryInput,
    { isEnabled: false, unit: "kg" },
    { isEnabled: false, stockQuantity: 0 },
    { ...disabled, unit: "oz" },
    { ...disabled, minimumStock: 0.1 },
    { ...disabled, stockQuantity: 0.001 },
    { ...inventory, unit: "pair" },
    { ...inventory, stockQuantity: 0.0001 },
    { ...inventory, minimumStock: -1 },
    { ...inventory, stockQuantity: "1" },
    { ...inventory, stockQuantity: NaN },
    { ...inventory, stockQuantity: Infinity },
    { ...inventory, stockQuantity: 2 ** 43 + 1 },
  );
  expect(
    catalog.createInventoryInput.parse({
      ...inventory,
      unit: "ml",
      stockQuantity: 0.1,
      minimumStock: 2 ** 43,
    }),
  ).toMatchObject({ stockQuantity: 0.1 });
});

test("patch shape preserves omissions, explicit null and zero until domain validation", () => {
  const expectedVersion = max;
  for (const schema of [
    catalog.updateProductInput,
    catalog.updateCategoryInput,
  ]) {
    rejects(
      schema,
      {},
      { name: "A" },
      { expectedVersion },
      ...[-1, 0, max + 1, 0.1, "1"].map((value) => ({
        name: "A",
        expectedVersion: value,
      })),
    );
    expect(schema.parse({ expectedVersion, description: "  " })).toEqual({
      expectedVersion,
      description: null,
    });
  }
  for (const patch of [
    { menu: {} },
    { inventory: {} },
    { menu: { isEnabled: 1 } },
    { inventory: { stockQuantity: 0.0001 } },
  ])
    rejects(catalog.updateProductInput, { expectedVersion, ...patch });
  const stored = catalog.createProductInput.parse({
    name: "Soup",
    menu,
    inventory,
    salePrice: 0,
  });
  for (const patch of [
    { menu: null, inventory: null },
    {
      categoryId: null,
      imageKey: null,
      subtitle: null,
      purchasePrice: null,
      salePrice: null,
    },
    { menu: { isEnabled: false } },
    { inventory: { stockQuantity: 0, minimumStock: null } },
    { salePrice: 0 },
  ]) {
    const input = { expectedVersion, ...patch };
    expect(catalog.updateProductInput.parse(input)).toEqual(input);
  }
  const partial = catalog.updateProductInput.parse({
    expectedVersion,
    menu: { isEnabled: true },
    inventory: { stockQuantity: 0.1 },
  });
  expect(mergeConfiguration(stored, partial)).toMatchObject({
    menu,
    inventory: { ...inventory, stockQuantity: 0.1 },
  });
  const clear = catalog.updateProductInput.parse({
    expectedVersion,
    menu: null,
  });
  expect(() => mergeConfiguration(stored, clear)).toThrow(
    new CatalogError("MENU_REMOVAL_FORBIDDEN"),
  );
});

test("query strings are canonical, bounded and strict", () => {
  expect(catalog.deleteQuery.parse({ expectedVersion: String(max) })).toEqual({
    expectedVersion: max,
  });
  rejects(
    catalog.deleteQuery,
    {},
    { expectedVersion: "0" },
    { expectedVersion: "1", id },
  );
  for (const value of [
    "-1",
    "+1",
    " 1",
    "01",
    "1.0",
    "1e1",
    "",
    String(max + 1),
    ["1", "2"],
    1,
    null,
  ]) {
    rejects(catalog.deleteQuery, { expectedVersion: value });
    rejects(catalog.productsQuery, { offset: value });
  }
  for (const query of [catalog.categoriesQuery, catalog.productsQuery]) {
    expect(query.parse({})).toEqual({ offset: 0, limit: 25 });
    for (const limit of [10, 25, 50])
      expect(
        query.parse({ q: " Café ", offset: String(max), limit: String(limit) }),
      ).toEqual({ q: "Café", offset: max, limit });
    rejects(
      query,
      { limit: "20" },
      { limit: 25 },
      { limit: ["10", "10"] },
      { q: ["A", "B"] },
      { q: "x".repeat(1001) },
      { cursor: "x" },
    );
  }
  for (const status of ["menu", "not_menu", "low_stock", "out_of_stock"]) {
    for (const filter of [categoryId, "uncategorized"])
      expect(
        catalog.productsQuery.parse({ categoryId: filter, status }),
      ).toMatchObject({ categoryId: filter, status });
  }
  rejects(
    catalog.productsQuery,
    { status: "all" },
    { categoryId: "" },
    { q: "x".repeat(101) },
  );
  rejects(catalog.categoriesQuery, { status: "menu" }, { categoryId });
});

test("admin DTOs and lists require complete JSON shapes and UTC dates", () => {
  expect(catalog.productResponse.parse({ data: product }).data).toEqual(
    product,
  );
  expect(catalog.categoryResponse.parse({ data: category }).data).toEqual(
    category,
  );
  expect(
    catalog.productsResponse.parse({ data: [product], pagination }),
  ).toEqual({ data: [product], pagination });
  expect(
    catalog.categoriesResponse.parse({
      data: [],
      pagination: { ...pagination, total: 0 },
    }).data,
  ).toEqual([]);
  const data = { categories: [category], products: [product], orderVersion: 1 };
  expect(catalog.adminMenuResponse.parse({ data })).toEqual({ data });
  rejects(catalog.adminMenuData, {
    ...data,
    products: [{ ...product, menu: null }],
  });
  rejects(catalog.productResponse, { data: product, token: "x" });
  for (const fields of [
    { deletedAt: null },
    { stockStatus: "empty" },
    { createdAt: new Date() },
    { lastUpdatedAt: "2026-01-01T00:00:00+02:00" },
    { categoryId },
    { imageUrl: null },
    { imageKey: null },
    { imageUrl: "http://example.com" },
    { version: 0 },
    { sortOrder: -1 },
    { inventory: { ...inventory, minimumStock: undefined } },
    { salePrice: null },
    { menu: { isEnabled: false } },
  ])
    rejects(catalog.productDTO, { ...product, ...fields });
  rejects(
    catalog.categoryDTO,
    { ...category, productCount: -1 },
    { ...category, productCount: 1.5 },
    { ...category, deletedAt: null },
  );
  rejects(
    catalog.productsResponse,
    { data: [] },
    { data: [], pagination: { ...pagination, total: max + 1 } },
    { data: [], pagination: { ...pagination, limit: 11 } },
  );
});

test("administrative products require exactly the derived stock status", () => {
  for (const [configuration, expected] of [
    [null, "not_tracked"],
    [{ ...inventory, isEnabled: false, stockQuantity: 0 }, "not_tracked"],
    [{ ...inventory, stockQuantity: 0 }, "out_of_stock"],
    [inventory, "low_stock"],
    [{ ...inventory, stockQuantity: 2 }, "low_stock"],
    [{ ...inventory, stockQuantity: 3 }, "in_stock"],
    [{ ...inventory, minimumStock: null }, "in_stock"],
    [{ ...inventory, minimumStock: 0 }, "in_stock"],
  ] as const) {
    for (const stockStatus of stockStatuses) {
      const dto = { ...product, inventory: configuration, stockStatus };
      expect(catalog.productDTO.safeParse(dto).success).toBe(
        stockStatus === expected,
      );
    }
  }
});

test("catalog DTO chronology matches UTC milliseconds supported by D1", () => {
  const epoch = "1970-01-01T00:00:00.000Z";
  const end = "9999-12-31T23:59:59.999Z";
  for (const [schema, dto] of [
    [catalog.productDTO, product],
    [catalog.categoryDTO, category],
  ] as const) {
    for (const timestamps of [
      { createdAt: epoch, lastUpdatedAt: epoch },
      { createdAt: end, lastUpdatedAt: end },
      { createdAt: epoch, lastUpdatedAt: end, version: 2 },
      { createdAt: epoch, lastUpdatedAt: "1970-01-01T00:00:00Z", version: 2 },
    ]) {
      const input = { ...dto, ...timestamps };
      expect(schema.parse(input)).toEqual(input);
    }
    rejects(
      schema,
      { ...dto, lastUpdatedAt: "2026-01-01T00:00:00.001Z" },
      { ...dto, lastUpdatedAt: epoch, version: 2 },
      { ...dto, lastUpdatedAt: epoch },
    );
    for (const invalid of [
      "1969-12-31T23:59:59.999Z",
      "+010000-01-01T00:00:00.000Z",
      "9999-12-31T23:59:59.9991Z",
      "2026-02-29T00:00:00.000Z",
      "2026-01-01T00:00:00+00:00",
      "2026-01-01T00:00:00",
    ])
      rejects(schema, { ...dto, createdAt: invalid, lastUpdatedAt: invalid });
  }
});

test("the public allowlist excludes every private Manager field and uses salePrice", () => {
  const item = {
    id,
    categoryId: null,
    name: "Tea",
    subtitle: null,
    description: null,
    imageUrl: null,
    salePrice: 0,
  };
  const group = { id: categoryId, name: "Meals", description: null };
  const data = {
    currency: "PYG",
    categories: [group],
    products: [{ ...item, categoryId }, item],
  };
  expect(catalog.publicMenuResponse.parse({ data })).toEqual({ data });
  expect(
    catalog.publicMenuData.parse({
      currency: "USD",
      categories: [],
      products: [],
    }).products,
  ).toEqual([]);
  rejects(
    catalog.publicMenuData,
    { ...data, currency: "pyg" },
    { ...data, orderVersion: 1 },
    { ...data, categories: [category] },
  );
  rejects(
    catalog.publicProduct,
    product,
    { ...item, salePrice: null },
    { ...item, price: 0 },
  );
  for (const [key, value] of Object.entries({
    ...product,
    deletedAt: null,
    authSubject: "private",
  })) {
    if (!(key in item))
      rejects(catalog.publicProduct, { ...item, [key]: value });
  }
});

test("menu ordering rejects duplicates globally and only allows a trailing null group", () => {
  const group = { categoryId, productIds: [id] },
    other = { categoryId: crypto.randomUUID(), productIds: [] };
  const last = { categoryId: null, productIds: [crypto.randomUUID()] };
  const reorder = (categories: unknown[]) => ({
    expectedOrderVersion: 1,
    categories,
  });
  for (const input of [reorder([]), reorder([group, other, last])])
    expect(catalog.reorderMenuInput.parse(input)).toEqual(input);
  rejects(
    catalog.reorderMenuInput,
    reorder([{ categoryId: null, productIds: [] }]),
    reorder([last, group]),
    reorder([last, last]),
    reorder([group, { ...group, productIds: [] }]),
    reorder([{ ...group, productIds: [id, id] }]),
    reorder([group, { ...last, productIds: [id.toUpperCase()] }]),
    reorder([{ ...group, sortOrder: 1 }]),
    { ...reorder([]), expectedOrderVersion: 0 },
  );
  expect(
    catalog.reorderMenuResponse.parse({ data: { orderVersion: max } }).data
      .orderVersion,
  ).toBe(max);
});

test("media metadata accepts only safe segments, HTTPS, supported types and 1 byte through 2 MiB", () => {
  const data = {
    key: "image_K-1.webp",
    url: imageUrl,
    contentType: "image/webp",
    sizeBytes: 2097152,
  };
  for (const contentType of ["image/png", "image/jpeg", "image/webp"])
    expect(
      catalog.mediaUploadResponse.parse({ data: { ...data, contentType } }).data
        .contentType,
    ).toBe(contentType);
  for (const key of [
    "",
    ".",
    "..",
    "a/b",
    "../x",
    "bad%20key",
    "a?b",
    "a\\b",
  ]) {
    rejects(catalog.mediaUploadData, { ...data, key });
    rejects(catalog.createProductInput, { name: "Tea", imageKey: key });
  }
  for (const change of [
    { url: "http://example.com" },
    { url: "https:foo" },
    { contentType: "image/gif" },
    { sizeBytes: 2097153 },
    { sizeBytes: 0 },
    { sizeBytes: 1.1 },
    { bytes: [] },
  ])
    rejects(catalog.mediaUploadData, { ...data, ...change });
});

test("catalog input and response schemas convert without registering any paths", () => {
  for (const [key, schema] of Object.entries(catalog)) {
    const io =
      key.endsWith("Input") || key.endsWith("Query") ? "input" : "output";
    const json = z.toJSONSchema(schema, { io });
    if (key === "imageKey")
      expect(json).toMatchObject({
        type: "string",
        maxLength: 1024,
        pattern: expect.any(String),
      });
    else if (key !== "catalogId")
      expect(json.additionalProperties, key).toBe(false);
  }
  const create = z.toJSONSchema(catalog.createProductInput, { io: "input" });
  expect(create.required).toEqual(["name"]);
  expect(create.properties?.menu).toMatchObject({
    anyOf: [
      { additionalProperties: false, required: ["isEnabled"] },
      { type: "null" },
    ],
  });
  const patch = z.toJSONSchema(catalog.updateProductInput, { io: "input" });
  expect(patch.required).toEqual(["expectedVersion"]);
  expect(JSON.stringify(patch)).not.toContain('"default"');
  const publicSchema = z.toJSONSchema(catalog.publicProduct);
  expect(Object.keys(publicSchema.properties!)).toEqual([
    "id",
    "categoryId",
    "name",
    "subtitle",
    "description",
    "imageUrl",
    "salePrice",
  ]);
  expect(publicSchema.properties?.salePrice).toMatchObject({
    type: "integer",
    minimum: 0,
    maximum: max,
  });
  expect(
    z.toJSONSchema(catalog.productsQuery, { io: "input" }).properties?.offset,
  ).toMatchObject({ type: "string", default: "0" });
});
