import { afterEach, expect, test, vi } from "vitest";
import { ApiError, createApiClient } from "../../../shared/api/client";
import {
  decodeCategories,
  decodeCategory,
  getCategory,
  listCategories,
  type CategoryDTO,
} from "./categories";
import type { ListQuery } from "./fields";

const category: CategoryDTO = {
  id: "715aa502-3805-4b2b-9acd-53ec251462d1",
  name: "Café",
  description: "Hot drinks\nand tea",
  sortOrder: 100,
  version: 1,
  createdAt: "2024-02-29T00:00:00Z",
  lastUpdatedAt: "2024-02-29T00:00:00.000Z",
  productCount: 0,
};
const pagination = { offset: 0, limit: 25, total: 1 };
const list = { data: [category], pagination };
const max = Number.MAX_SAFE_INTEGER;
const nilId = "00000000-0000-0000-0000-000000000000";
const maxId = "ffffffff-ffff-ffff-ffff-ffffffffffff";

test("accepts canonical category output including special UUIDs and safe integer boundaries", () => {
  for (const id of [
    nilId,
    maxId,
    ...Array.from("12345678", (v) =>
      category.id.replace("-4b2b", "-" + v + "b2b"),
    ),
  ]) {
    const data = { ...category, id };
    expect(decodeCategory({ data })).toEqual(data);
  }
  const data = {
    ...category,
    name: "🍲".repeat(50),
    description: null,
    version: max,
    sortOrder: max,
    productCount: max,
  };
  expect(decodeCategory({ data })).toEqual(data);
  const updated = {
    ...data,
    description: "🍲".repeat(500),
    sortOrder: 0,
    productCount: 1,
  };
  expect(decodeCategory({ data: updated })).toEqual(updated);
});

test("requires closed envelopes and complete canonical category rows", () => {
  for (const value of [
    null,
    [],
    {},
    category,
    { data: [category] },
    { data: category, extra: true },
  ])
    expect(decodeCategory(value)).toBeUndefined();
  for (const field of Object.keys(category)) {
    const data = Object.fromEntries(
      Object.entries(category).filter(([key]) => key !== field),
    );
    expect(decodeCategory({ data })).toBeUndefined();
  }
  for (const fields of [
    { deletedAt: null },
    ...[
      null,
      "",
      "bad",
      category.id.toUpperCase(),
      maxId.toUpperCase(),
      category.id.replace("-4b2b", "-9b2b"),
      category.id.replace("-9acd", "-cacd"),
    ].map((id) => ({ id })),
    ...[
      null,
      "",
      " ",
      "a\ud800",
      "a\udfff",
      " Food",
      "Food ",
      "a\nb",
      "a\u0085b",
      "a\u2028b",
      "a\u2029b",
      "\u0301 \u0300",
      "🍲".repeat(50) + "x",
    ].map((name) => ({ name })),
    ...[
      "a\ud800",
      "a\udfff",
      0,
      "",
      " ",
      " text",
      "text ",
      "🍲".repeat(500) + "x",
    ].map((description) => ({ description })),
    { version: 0 },
    ...["version", "sortOrder", "productCount"].flatMap((field) =>
      [-1, 1.5, max + 1, "1", null].map((value) => ({ [field]: value })),
    ),
  ]) {
    const data = { ...category, ...fields };
    expect(decodeCategory({ data })).toBeUndefined();
    expect(
      decodeCategories({ data: [category, data], pagination }),
    ).toBeUndefined();
  }
});

test("checks UTC instants, exact D1 milliseconds and version chronology", () => {
  const epoch = "1970-01-01T00:00:00Z";
  const end = "9999-12-31T23:59:59.999Z";
  for (const fields of [
    { createdAt: epoch, lastUpdatedAt: epoch },
    { createdAt: end, lastUpdatedAt: end },
    { createdAt: epoch, lastUpdatedAt: end, version: 2 },
    { createdAt: epoch, lastUpdatedAt: epoch, version: 2 },
    {
      createdAt: "2024-02-29T00:00:00.1Z",
      lastUpdatedAt: "2024-02-29T00:00:00.10000Z",
    },
  ]) {
    const data = { ...category, ...fields };
    expect(decodeCategory({ data })).toEqual(data);
  }
  for (const timestamp of [
    null,
    "1969-12-31T23:59:59.999Z",
    "+010000-01-01T00:00:00.000Z",
    "9999-12-31T23:59:59.9991Z",
    "2024-02-29T00:00:00.0000001Z",
    "2025-02-29T00:00:00Z",
    "2026-04-31T00:00:00Z",
    "2026-01-01T24:00:00Z",
    "2026-01-01T00:00Z",
    "2026-01-01T00:00:00+00:00",
    "2026-01-01T00:00:00",
  ]) {
    expect(
      decodeCategory({
        data: { ...category, createdAt: timestamp, lastUpdatedAt: timestamp },
      }),
    ).toBeUndefined();
  }
  for (const fields of [
    { lastUpdatedAt: end },
    { lastUpdatedAt: epoch, version: 2 },
  ])
    expect(
      decodeCategory({ data: { ...category, ...fields } }),
    ).toBeUndefined();
});

test("preserves server pagination and counts independently of row order, length and version", () => {
  for (const page of [
    list,
    { data: [], pagination: { offset: 0, limit: 10, total: 0 } },
    { data: [], pagination: { offset: max, limit: 50, total: 1 } },
    {
      data: [{ ...category, productCount: 2 }, category],
      pagination: { ...pagination, total: max },
    },
  ])
    expect(decodeCategories(page)).toEqual(page);
});

test("rejects malformed list envelopes, rows and pagination", () => {
  for (const value of [
    null,
    [],
    { data: [] },
    { pagination },
    { data: category, pagination },
    { data: [category, null], pagination },
    { ...list, extra: true },
    ...[
      null,
      [],
      {},
      { offset: 0, total: 0 },
      { ...pagination, page: 1 },
      ...[0, 20, "25", 100].map((limit) => ({ ...pagination, limit })),
      ...["offset", "total"].flatMap((field) =>
        [-1, 0.5, max + 1, "1"].map((value) => ({
          ...pagination,
          [field]: value,
        })),
      ),
    ].map((pagination) => ({ ...list, pagination })),
  ])
    expect(decodeCategories(value)).toBeUndefined();
});

const apiBaseUrl = "https://api.example.com";
const request = createApiClient({ apiBaseUrl });
const url = apiBaseUrl + "/api/v1/admin/categories";
const signal = new AbortController().signal;

afterEach(() => {
  vi.unstubAllGlobals();
});

test("reads only the canonical category paths through the configured GET transport", async () => {
  const outOfRange = {
    data: [],
    pagination: { offset: max, limit: 10, total: 1 },
  };
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json(list))
    .mockResolvedValueOnce(Response.json(outOfRange))
    .mockResolvedValueOnce(Response.json({ data: category }));
  vi.stubGlobal("fetch", fetch);
  await expect(listCategories(request, { q: " \t " }, signal)).resolves.toEqual(
    list,
  );
  await expect(
    listCategories(
      request,
      { q: "  Café  '%_\" &+  ", offset: max, limit: 10 },
      signal,
    ),
  ).resolves.toEqual(outOfRange);
  await expect(
    getCategory(request, category.id.toUpperCase(), signal),
  ).resolves.toEqual(category);
  const options = {
    method: "GET",
    credentials: "include",
    cache: "no-store",
    redirect: "error",
    signal: expect.any(AbortSignal),
    body: undefined,
    headers: undefined,
  };
  expect(fetch.mock.calls).toEqual([
    [new URL(url + "?offset=0&limit=25"), options],
    [
      new URL(
        url +
          "?q=Caf%C3%A9++%27%25_%22+%26%2B&offset=9007199254740991&limit=10",
      ),
      options,
    ],
    [new URL(url + "/" + category.id), options],
  ]);
});

test("accepts matching category IDs including Nil and Max", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  for (const id of [category.id, nilId, maxId]) {
    const data = { ...category, id };
    fetch.mockResolvedValueOnce(Response.json({ data }));
    await expect(getCategory(request, id, signal)).resolves.toEqual(data);
  }
});

test("rejects a valid category returned for a different ID", async () => {
  const body = {
    data: { ...category, id: "83d36f89-af08-47db-b274-a47239503b58" },
  };
  expect(decodeCategory(body)).toEqual(body.data);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(body)));

  const result = getCategory(request, category.id, signal);
  await expect(result).rejects.toBeInstanceOf(ApiError);
  await expect(result).rejects.toMatchObject({ kind: "response", status: 200 });
});

test.each([
  { field: "offset", query: { offset: 25 } },
  { field: "limit", query: { limit: 10 } },
] as const)("rejects a valid page with the wrong $field", async ({ query }) => {
  expect(decodeCategories(list)).toEqual(list);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(list)));

  const result = listCategories(request, query, signal);
  await expect(result).rejects.toBeInstanceOf(ApiError);
  await expect(result).rejects.toMatchObject({ kind: "response", status: 200 });
});

test("checks the page requested before the caller changed its filters", async () => {
  const filters: ListQuery = { offset: 50, limit: 50 };
  const page = { data: [], pagination: { ...filters, total: 1 } };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(page)));

  const result = listCategories(request, filters, signal);
  filters.offset = 0;
  filters.limit = 25;
  await expect(result).resolves.toEqual(page);
});

test("refuses invalid IDs, filters and pagination before dispatch", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const id of [
    "",
    maxId.toUpperCase(),
    "bad",
    "../" + category.id,
    category.id + "?q=x",
    category.id + "/",
    category.id.replace("-", "%2D"),
  ])
    await expect(getCategory(request, id, signal)).rejects.toMatchObject({
      kind: "request",
    });
  for (const query of [
    { q: "\u0301" },
    { q: "🍲".repeat(501) },
    { q: "a\ud800" },
    { q: "a\udfff" },
    { offset: 0, status: "all" },
    ...[-1, 0.5, Infinity, max + 1].map((offset) => ({ offset })),
  ])
    await expect(listCategories(request, query, signal)).rejects.toMatchObject({
      kind: "request",
    });
  await expect(
    // @ts-expect-error Enforce the allowlist for untyped input as well.
    listCategories(request, { limit: 20 }, signal),
  ).rejects.toMatchObject({ kind: "request" });
  expect(fetch).not.toHaveBeenCalled();
});

test("propagates caller cancellation and preserves typed response and HTTP failures", async () => {
  const controller = new AbortController();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockReturnValueOnce(new Promise(() => {}))
    .mockResolvedValueOnce(Response.json({ data: [category] }))
    .mockResolvedValueOnce(Response.json({ data: null }))
    .mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: "NOT_FOUND",
            message: "Missing",
            requestId: category.id,
          },
        },
        { status: 404 },
      ),
    );
  vi.stubGlobal("fetch", fetch);
  const pending = listCategories(request, {}, controller.signal);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ kind: "cancelled" });
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  await expect(listCategories(request, {}, signal)).rejects.toMatchObject({
    kind: "response",
  });
  await expect(getCategory(request, category.id, signal)).rejects.toMatchObject(
    { kind: "response" },
  );
  const missing = getCategory(request, category.id, signal);
  await expect(missing).rejects.toBeInstanceOf(ApiError);
  await expect(missing).rejects.toMatchObject({
    kind: "http",
    status: 404,
    code: "NOT_FOUND",
  });
  expect(fetch).toHaveBeenCalledTimes(4);
});
