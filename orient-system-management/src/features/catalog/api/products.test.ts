import { afterEach, expect, test, vi } from "vitest";
import { createApiClient } from "../../../shared/api/client";
import { categoryOptions } from "./categories";
import {
  decodeProduct,
  getProduct,
  listProducts,
  mediaUrl,
  productParams,
  quantity,
  stockStatus,
  type ProductDTO,
} from "./products";
import {
  draftFor,
  productWrite,
  validateProduct,
  type ProductIntent,
} from "./productWrites";
import { uploadImage } from "./media";
const origin = "https://api.example.com";
const api = createApiClient({ apiBaseUrl: origin });
const id = "8ee7d05f-74ca-4c67-9b14-b758686bbc2d";
const other = "715aa502-3805-4b2b-9acd-53ec251462d1";
const createdAt = "2026-12-31T12:00:00.000Z";
const inventory = {
  unit: "kg",
  isEnabled: true,
  stockQuantity: 1.001,
  minimumStock: 2,
} as const;
const product: ProductDTO = {
  id,
  createdAt,
  lastUpdatedAt: createdAt,
  version: 3,
  sortOrder: 0,
  name: "Tea",
  subtitle: null,
  description: null,
  categoryId: null,
  categoryName: null,
  purchasePrice: 1,
  salePrice: 0,
  menu: { isEnabled: true, isAvailable: false },
  inventory,
  stockStatus: "low_stock",
  imageKey: null,
  imageUrl: null,
};
const signal = new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

test("rejects open shapes, inconsistent nullable pairs, chronology, prices, category, menu and inventory", () => {
  const key = "legacy.image~1",
    url = origin + "/api/v1/public/media/" + key;
  const read = (fields: object) =>
    decodeProduct({ data: { ...product, ...fields } }, origin);
  expect(read({ imageKey: key, imageUrl: url })).toBeDefined();
  expect(decodeProduct({ data: product, extra: 1 }, origin)).toBeUndefined();
  for (const fields of [
    { extra: true },
    { id: id.toUpperCase() },
    { categoryId: id },
    { categoryName: "Group" },
    { name: " a " },
    { name: "a\nB" },
    { name: "\ud800" },
    { subtitle: "" },
    { subtitle: "a\tb" },
    { description: "a".repeat(1001) },
    { version: 0 },
    { lastUpdatedAt: "2025-01-01T00:00:00Z" },
    { createdAt: "2026-02-31T12:00:00Z" },
    { purchasePrice: -1 },
    { salePrice: null },
    { salePrice: 1.1 },
    { salePrice: 2 ** 53 },
    { menu: { isEnabled: true } },
    { menu: { ...product.menu, price: 2 } },
    { inventory: { ...inventory, unit: "unit" } },
    { inventory: { ...inventory, minimumStock: 0.0001 } },
    { inventory: null },
    { stockStatus: "in_stock" },
    { imageKey: key },
    { imageKey: "..", imageUrl: url },
    { imageKey: key, imageUrl: url + "?x=1" },
    { imageKey: key, imageUrl: url.replace("api.", "other.") },
    { imageKey: key, imageUrl: url + "a" },
  ])
    expect(read(fields)).toBeUndefined();
  expect(stockStatus({ ...inventory, stockQuantity: 2 })).toBe("low_stock");
  expect(stockStatus({ ...inventory, stockQuantity: 0 })).toBe("out_of_stock");
  expect(stockStatus({ ...inventory, isEnabled: false })).toBe("not_tracked");
  expect(stockStatus({ ...inventory, minimumStock: null })).toBe("in_stock");
});
test("correlates the product query, response status, list window and detail or patch identity", async () => {
  expect(
    productParams({ q: "  Café  ", categoryId: other, status: "menu" }),
  ).toEqual({
    offset: 0,
    limit: 25,
    q: "Café",
    categoryId: other,
    status: "menu",
  });
  for (const query of [
    { q: "a\tb" },
    { q: "\ud800" },
    { q: "e".repeat(101) },
    { q: "\u0301" },
    { categoryId: "all" },
    { limit: 20 },
    { status: "available" },
    { offset: -1 },
    { extra: 1 },
  ])
    expect(() =>
      productParams(query as Parameters<typeof productParams>[0]),
    ).toThrow();
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const page = {
    data: [product],
    pagination: { offset: 0, limit: 10, total: 1 },
  };
  fetch.mockResolvedValueOnce(Response.json(page));
  await listProducts(
    api,
    { q: " A %_ ", categoryId: "uncategorized", limit: 10, status: "not_menu" },
    signal,
  );
  expect(String(fetch.mock.calls[0]?.[0])).toBe(
    origin +
      "/api/v1/admin/products?offset=0&limit=10&q=A+%25_&categoryId=uncategorized&status=not_menu",
  );
  for (const response of [
    Response.json(page, { status: 201 }),
    Response.json({ ...page, pagination: { ...page.pagination, offset: 1 } }),
    Response.json({ ...page, pagination: { ...page.pagination, limit: 25 } }),
    Response.json({ ...page, data: [] }),
  ]) {
    fetch.mockResolvedValueOnce(response);
    await expect(
      listProducts(api, { limit: 10 }, signal),
    ).rejects.toMatchObject({ kind: "response" });
  }
  fetch.mockResolvedValueOnce(Response.json({ data: product }));
  await expect(getProduct(api, other, signal)).rejects.toMatchObject({
    kind: "response",
  });
  const write = productWrite(
    {
      method: "PATCH",
      id: other,
      expectedVersion: 2,
      oldKey: null,
      changes: { salePrice: 0 },
    },
    origin,
    undefined,
    () => undefined,
  );
  if (write.method === "DELETE") throw Error();
  expect(write.decode({ data: product })).toBeUndefined();
});
test("correlates canonical product receipts with the captured image, including omission and explicit removal", () => {
  const receipt = (imageKey: string | null, version = 1) => ({
    data: {
      ...product,
      version,
      imageKey,
      imageUrl: imageKey && mediaUrl(origin, imageKey),
    },
  });
  function decoder(intent: ProductIntent, uploaded?: string) {
    const action = productWrite(intent, origin, uploaded, () => undefined);
    if (action.method === "DELETE") throw Error();
    return action.decode;
  }
  const create = { method: "POST", changes: { name: product.name } } as const;
  for (const changes of [
    create.changes,
    { ...create.changes, imageKey: null },
  ]) {
    const decode = decoder({ ...create, changes });
    expect(decode(receipt(null))).toEqual(receipt(null).data);
    expect(decode(receipt(id))).toBeUndefined();
  }
  const post = decoder(create, other);
  expect(post(receipt(other))).toEqual(receipt(other).data);
  expect(post(receipt(other, 2))).toBeUndefined();
  expect(post(receipt(id))).toBeUndefined();
  expect(post(receipt(null))).toBeUndefined();

  const edit: ProductIntent = {
    method: "PATCH",
    id,
    expectedVersion: 2,
    oldKey: id,
    changes: { salePrice: 0 },
  };
  const replace = decoder(edit, other);
  const clear = decoder({ ...edit, changes: { imageKey: null } });
  const unchanged = decoder(edit);
  edit.oldKey = null;
  edit.changes.imageKey = null;
  expect(replace(receipt(other, 3))).toEqual(receipt(other, 3).data);
  expect(replace(receipt(id, 3))).toBeUndefined();
  expect(replace(receipt(null, 3))).toBeUndefined();
  expect(clear(receipt(null, 3))).toEqual(receipt(null, 3).data);
  expect(clear(receipt(id, 3))).toBeUndefined();
  expect(unchanged(receipt(id, 3))).toEqual(receipt(id, 3).data);
  expect(unchanged(receipt(other, 3))).toBeUndefined();
  expect(unchanged(receipt(null, 3))).toBeUndefined();
  const inline = decoder({
    method: "PATCH",
    inline: true,
    id,
    expectedVersion: 2,
    oldKey: null,
    changes: { menu: { isAvailable: false } },
  });
  expect(inline(receipt(null, 3))).toEqual(receipt(null, 3).data);
  expect(inline(receipt(other, 3))).toBeUndefined();
});

test("traverses all category pages once without q, refuses drift, duplicates, runaway totals and cancellation", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const rows = Array.from({ length: 51 }, (_, i) => ({
    id: crypto.randomUUID(),
    name: String(i),
    description: null,
    productCount: 0,
    sortOrder: i,
    version: 1,
    createdAt,
    lastUpdatedAt: createdAt,
  }));
  const page = (
    offset: number,
    total = 51,
    data = rows.slice(offset, offset + 50),
  ) => Response.json({ data, pagination: { offset, total, limit: 50 } });
  fetch.mockResolvedValueOnce(page(0)).mockResolvedValueOnce(page(50));
  expect(await categoryOptions(api, signal)).toHaveLength(51);
  expect(fetch.mock.calls.map(([url]) => url.search)).toEqual([
    "?offset=0&limit=50",
    "?offset=50&limit=50",
  ]);
  for (const last of [
    page(50, 52),
    page(50, 51, rows.slice(0, 1)),
    page(50, 51, []),
  ]) {
    fetch.mockResolvedValueOnce(page(0)).mockResolvedValueOnce(last);
    await expect(categoryOptions(api, signal)).rejects.toMatchObject({
      kind: "response",
    });
  }
  fetch.mockResolvedValueOnce(page(0, 5001));
  await expect(categoryOptions(api, signal)).rejects.toThrow();
  const controller = new AbortController();
  fetch.mockImplementationOnce(async () => {
    controller.abort();
    return page(0);
  });
  await expect(categoryOptions(api, controller.signal)).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(10);
});
test("validates exact decimal text, safe money, UTF-16, menu dependencies and canonical changes", () => {
  for (const [input, value] of [
    ["1.001", 1.001],
    ["0,003", 0.003],
    ["8796093022207.999", 8796093022207.999],
    ["8796093022208", 8796093022208],
  ] as const)
    expect(quantity(input, "l")).toBe(value);
  for (const text of [
    "",
    "-1",
    "+2",
    "2e3",
    ".4",
    "1.0010",
    "8796093022208.001",
    "1.0000000000001",
    "NaN",
    "1.",
  ])
    expect(quantity(text, "kg")).toBeUndefined();
  for (const unit of ["unit", "pair"] as const)
    expect(quantity("1.5", unit)).toBeUndefined();
  const fresh = draftFor();
  const create = (fields: Partial<typeof fresh>) =>
    validateProduct({ ...fresh, name: "Tea", ...fields }, undefined, []);
  expect(create({}).intent).toMatchObject({ changes: { name: "Tea" } });
  expect(
    create({ menu: true, available: false }).errors.salePrice,
  ).toBeTruthy();
  expect(
    create({
      menu: true,
      salePrice: "0",
      purchasePrice: String(Number.MAX_SAFE_INTEGER),
    }).intent?.method,
  ).toBe("POST");
  for (const text of ["-1", "2.5", "1e4", String(2 ** 53)])
    expect(create({ purchasePrice: text }).intent).toBeUndefined();
  expect(
    create({
      name: "🍵".repeat(50),
      description: "x\ny",
      subtitle: "a".repeat(150),
    }).intent,
  ).toBeDefined();
  for (const fields of [
    { name: "🍵".repeat(51) },
    { subtitle: "x\ny" },
    { description: "\ud800" },
    { categoryId: other },
    { tracked: true, stock: "" },
    { tracked: true, minimum: "1.001" },
  ])
    expect(create(fields).intent).toBeUndefined();
  const draft = draftFor(product);
  const edit = (fields: Partial<typeof draft>) =>
    validateProduct({ ...draft, ...fields }, product, []);
  expect(
    edit({ name: " Tea ", subtitle: " ", stock: "01,001", salePrice: "00" })
      .intent,
  ).toBeUndefined();
  expect(edit({ unit: "g" }).intent).toBeUndefined();
  expect(edit({ unit: "g", confirmed: true }).intent).toEqual({
    method: "PATCH",
    id,
    expectedVersion: 3,
    oldKey: null,
    changes: {
      inventory: { unit: "g", stockQuantity: 1.001, minimumStock: 2 },
      purchasePrice: 1,
    },
  });
  expect(
    edit({ tracked: false, menu: false, salePrice: "" }).intent,
  ).toMatchObject({
    changes: {
      inventory: { isEnabled: false },
      menu: { isEnabled: false },
      salePrice: null,
    },
  });
  expect(edit({ purchasePrice: "", minimum: "" }).intent).toMatchObject({
    changes: { purchasePrice: null, inventory: { minimumStock: null } },
  });
});
test("correlates media size, MIME, UUID and exact public URL", () => {
  const file = new Blob(["test"], { type: "image/png" });
  const action = uploadImage(file, origin, () => undefined);
  if (action.method === "DELETE") throw Error();
  const data = {
    key: id,
    url: origin + "/api/v1/public/media/" + id,
    contentType: file.type,
    sizeBytes: file.size,
  };
  expect(action.decode({ data })).toBe(id);
  for (const patch of [
    { url: data.url + "?" },
    { key: "not-uuid" },
    { sizeBytes: 2 },
    { contentType: "image/webp" },
    { extra: 0 },
  ])
    expect(action.decode({ data: { ...data, ...patch } })).toBeUndefined();
});
