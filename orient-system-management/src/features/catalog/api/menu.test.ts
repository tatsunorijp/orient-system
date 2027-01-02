import { afterEach, expect, test, vi } from "vitest";
import { createApiClient } from "../../../shared/api/client";
import { orderPath, type MenuOrder } from "../../../shared/api/catalog";
import type { JsonWrite } from "../../../shared/api/keyed";
import { decodeMenu, getMenu, reorderMenu } from "./menu";
import {
  groupMenu,
  visibleGroups,
  moveItem,
  orderFor,
  sameOrder,
  preservesMembership,
} from "../menu";

const origin = "https://api.example.com";
const api = createApiClient({ apiBaseUrl: origin });
const signal = new AbortController().signal;
const uuid = (i: number) =>
  "aaaaaa00-3805-4b2b-9acd-" + String(i).padStart(12, "0");
const time = "2026-12-01T00:00:00Z";
const base = {
  version: 1,
  createdAt: time,
  lastUpdatedAt: time,
  description: null,
  sortOrder: 10,
};
const a = { ...base, id: uuid(1), name: "Café", productCount: 20 };
const b = { ...a, id: uuid(2), name: "Empty", productCount: 0 };
const p = {
  ...base,
  id: uuid(3),
  name: "Té [%]",
  categoryId: a.id,
  categoryName: a.name,
  subtitle: "Seasonal",
  salePrice: 0,
  purchasePrice: null,
  menu: { isEnabled: true, isAvailable: true },
  inventory: {
    isEnabled: true,
    unit: "unit",
    stockQuantity: 0,
    minimumStock: 1,
  },
  stockStatus: "out_of_stock",
  imageKey: null,
  imageUrl: null,
} as const;
const other = {
  ...p,
  id: uuid(4),
  name: "Hot",
  menu: { isEnabled: true, isAvailable: false },
};
const loose = { ...p, id: uuid(5), categoryId: null, categoryName: null };
const menu = {
  orderVersion: 4,
  categories: [a, b],
  products: [p, other, loose],
};
const decode = (data: unknown) => decodeMenu({ data }, origin);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("accepts only the coherent admin projection, including ties, real empty groups and a final null group", () => {
  expect(decode(menu)).toEqual(menu);
  expect(
    decode({ orderVersion: 1, categories: [], products: [] }),
  ).toBeDefined();
  expect(decodeMenu({ data: menu, extra: 0 }, origin)).toBeUndefined();
  for (const change of [
    { extra: 1 },
    { orderVersion: 0 },
    { orderVersion: 2 ** 53 },
    { categories: [a, a] },
    { categories: [b, a] },
    { categories: [{ ...a, productCount: -1 }] },
    { categories: [b] },
    { products: [p, p] },
    { products: [other, p] },
    { products: [loose, p] },
    { products: [{ ...p, categoryName: "Tea" }] },
    { products: [{ ...p, id: p.id.toUpperCase() }] },
    { products: [{ ...p, menu: null }] },
    { products: [{ ...p, menu: { isAvailable: false, isEnabled: false } }] },
    { products: [{ ...p, stockStatus: "low_stock" }] },
    { products: [{ ...p, extra: true }] },
    { products: [{ ...p, categoryId: null }] },
    { products: [{ ...p, categoryId: b.id, categoryName: b.name }, other] },
  ])
    expect(decode({ ...menu, ...change })).toBeUndefined();
});

test("keeps full counts and IDs while filtering names, manual state and stock locally", () => {
  const groups = groupMenu(menu);
  const filter = (q = "", status = "", category = "") =>
    visibleGroups(groups, { q, status, category });
  expect(filter().map((g) => [g.id, g.count])).toEqual([
    [a.id, 2],
    [b.id, 0],
    [null, 1],
  ]);
  expect(filter("TE [%]", "available", a.id)).toMatchObject([
    { count: 2, rows: [p] },
  ]);
  expect(filter("Seasonal")).toEqual([]);
  expect(filter("Hot", "available")).toEqual([]);
  expect(filter("Hot", "available", a.id)).toMatchObject([
    { rows: [], count: 2 },
  ]);
  expect(filter("", "out_of_stock", "uncategorized")).toMatchObject([
    { rows: [loose] },
  ]);
  expect(filter("", "unavailable")).toMatchObject([{ rows: [other] }]);
  const original = orderFor(4, groups);
  expect(Object.isFrozen(original.categories[0]?.productIds)).toBe(true);
  const moved = moveItem(moveItem(groups, { id: b.id, to: 0 }), {
    group: a.id,
    id: p.id,
    to: 1,
  });
  expect(orderFor(4, moved)).toEqual({
    expectedOrderVersion: 4,
    categories: [
      { categoryId: b.id, productIds: [] },
      { categoryId: a.id, productIds: [other.id, p.id] },
      { categoryId: null, productIds: [loose.id] },
    ],
  });
  for (const move of [
    { id: a.id, to: 2 },
    { id: p.id, group: null, to: 0 },
    { id: p.id, group: b.id, to: 0 },
    { id: p.id, group: a.id, to: -1 },
  ])
    expect(sameOrder(original, orderFor(4, moveItem(groups, move)))).toBe(true);
  expect(orderFor(4, groupMenu(menu))).toEqual(original);
});

test("allows a full order above ordinary JSON limits and rejects the next entity before UUID allocation", async () => {
  const categories = Array.from({ length: 1500 }, (_, i) => ({
    ...a,
    id: uuid(i),
    name: "Group " + i,
  }));
  const full = { ...menu, categories, products: [] };
  expect(decode(full)).toEqual(full);
  expect(decode({ ...full, products: [loose] })).toBeUndefined();
  const json = orderFor(4, groupMenu(full));
  expect(JSON.stringify(json).length).toBeGreaterThan(8192);
  const random = vi.spyOn(crypto, "randomUUID");
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ data: { orderVersion: 5 } }));
  vi.stubGlobal("fetch", fetch);
  const prepared = api.prepareWrite({
    method: "PATCH",
    path: orderPath,
    json,
    decode: () => true,
  });
  await prepared.send(signal);
  expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(json));
  const last = { categoryId: null, productIds: [loose.id] };
  expect(() =>
    api.prepareWrite({
      method: "PATCH",
      path: orderPath,
      json: { ...json, categories: [...json.categories, last] },
      decode: () => true,
    }),
  ).toThrow();
  expect(random).toHaveBeenCalledTimes(1);
});
test("preflight rejects foreign shapes, repeated IDs, misplaced null and unsafe revisions before key generation", () => {
  const json = orderFor(4, groupMenu(menu));
  const [first, empty, last] = json.categories;
  const random = vi.spyOn(crypto, "randomUUID");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const patch of [
    { method: "PUT" },
    { path: orderPath + "/" },
    { query: {} },
    { headers: {} },
    { file: new Blob(["x"]) },
    ...[
      { expectedOrderVersion: 0 },
      { expectedOrderVersion: Number.MAX_SAFE_INTEGER },
      { sortOrder: 0 },
      ...[
        [first, first],
        [last, empty],
        [last, last],
        [{ ...last, productIds: [] }],
        [{ ...first, position: 1 }],
        [{ ...first, productIds: [p.id, p.id] }],
        [first, { ...empty, productIds: [p.id] }],
        [{ ...first, categoryId: a.id.toUpperCase() }],
        [{ ...first, productIds: ["x"] }],
      ].map((categories) => ({ categories })),
    ].map((change) => ({ json: { ...json, ...change } })),
  ]) {
    const action = {
      method: "PATCH",
      path: orderPath,
      json,
      decode: () => true,
      ...patch,
    } as JsonWrite<boolean>;
    expect(() => api.prepareWrite(action)).toThrow();
  }
  expect(random).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
test("requires exact 200 reads and a closed receipt correlated with the original effective change", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  fetch.mockResolvedValueOnce(Response.json({ data: menu }, { status: 201 }));
  await expect(getMenu(api, signal)).rejects.toMatchObject({
    kind: "response",
  });
  const ids = [p.id, other.id];
  const json: MenuOrder = {
    expectedOrderVersion: 4,
    categories: [{ categoryId: a.id, productIds: ids }],
  };
  const write = reorderMenu(json, () => undefined);
  if (write.method !== "PATCH") throw Error();
  const prepared = api.prepareWrite(write);
  ids.reverse();
  for (const response of [
    Response.json({ data: { orderVersion: 5 } }, { status: 201 }),
    ...[
      { orderVersion: 4 },
      { orderVersion: 6 },
      { orderVersion: 5, extra: 0 },
      { orderVersion: "5" },
    ].map((data) => Response.json({ data })),
  ]) {
    fetch.mockResolvedValueOnce(response);
    await expect(prepared.send(signal)).rejects.toMatchObject({
      kind: "response",
    });
  }
  fetch.mockResolvedValueOnce(Response.json({ data: { orderVersion: 5 } }));
  await expect(prepared.send(signal)).resolves.toBe(5);
  const calls = fetch.mock.calls.slice(1);
  expect(
    new Set(
      calls.map(([, r]) => new Headers(r?.headers).get("Idempotency-Key")),
    ).size,
  ).toBe(1);
  expect(new Set(calls.map(([, r]) => r?.body))).toEqual(
    new Set([
      JSON.stringify({
        ...json,
        categories: [{ categoryId: a.id, productIds: [p.id, other.id] }],
      }),
    ]),
  );
});

test("refuses a complete-looking permutation that silently moved products between groups", () => {
  const original = orderFor(4, groupMenu(menu));
  const foreign = orderFor(
    4,
    groupMenu({
      ...menu,
      products: [
        { ...p, categoryId: b.id, categoryName: b.name },
        other,
        loose,
      ],
    }),
  );
  expect(preservesMembership(original, foreign)).toBe(false);
  expect(
    preservesMembership(
      original,
      orderFor(4, moveItem(groupMenu(menu), { id: a.id, to: 1 })),
    ),
  ).toBe(true);
});
