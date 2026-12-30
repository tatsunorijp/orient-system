import { QueryClient, type QueryKey } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import { privateQuery, signIn } from "../../auth";
import { createApiClient } from "../../../shared/api/client";
import { listCategories } from "../api/categories";
import { catalogKeys as keys } from "./keys";

const id = "715aa502-3805-4b2b-9acd-53ec251462d1";
const other = "00000000-0000-0000-0000-000000000000";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("snapshots the effective GET inputs without drafts or session state", () => {
  const first = keys.categoryList({});
  expect(first).toStrictEqual([
    "catalog",
    "categories",
    "list",
    { offset: 0, limit: 25 },
  ]);
  expect(keys.categoryList({ q: "  ", offset: 0, limit: 25 })).toStrictEqual(
    first,
  );
  const query = { q: "  Café  %_  ", offset: 10, limit: 10 } as const;
  const draft = { ...query, q: query.q.trim(), offset: 10 };
  const key = keys.categoryList(draft);
  draft.q = "Tea";
  draft.offset = 20;
  expect(key).toStrictEqual(keys.categoryList(query));
  expect(key[3]).toStrictEqual({ q: "Café  %_", offset: 10, limit: 10 });
  expect(keys.categoryDetail(id.toUpperCase())).toStrictEqual([
    "catalog",
    "categories",
    "detail",
    id,
  ]);
  expect(() => keys.categoryDetail("invalid")).toThrow();
  expect(() => keys.categoryList({ q: "\u0301" })).toThrow();
  expect(() => keys.categoryList({ offset: -1 })).toThrow();
});

function scoped(client: QueryClient, key: QueryKey) {
  return privateQuery(client, key, async () => "read").queryKey;
}

test("matches scoped lists and details by prefix without selecting unrelated resources", () => {
  const client = new QueryClient();
  const lists = [
    keys.categoryList({}),
    keys.categoryList({ q: "Tea" }),
    keys.categoryList({ offset: 25 }),
    keys.categoryList({ limit: 50 }),
  ];
  const details = [keys.categoryDetail(id), keys.categoryDetail(other)];
  for (const key of [
    ...lists,
    ...details,
    ["other", "categories"],
    ["catalog", "other"],
  ])
    client.setQueryData(scoped(client, key), "cached");
  const matches = (key: QueryKey) =>
    client
      .getQueriesData({ queryKey: scoped(client, key) })
      .map(([key]) => key.slice(2));
  expect(matches(keys.categoryLists)).toEqual(lists);
  expect(matches(keys.categoryDetails)).toEqual(details);
  expect(matches(keys.categories)).toEqual([...lists, ...details]);
  expect(client.getQueriesData({ queryKey: keys.root })).toEqual([]);
  client.clear();
});

function mockSignIn() {
  const email = "user@example.com";
  const createdAt = "2025-01-01T00:00:00Z";
  const document = {
    redirect: false,
    data: {
      user: {
        id,
        email,
        name: "Example",
        role: "user",
        isActive: true,
        lastLoginAt: null,
        createdAt,
        updatedAt: createdAt,
      },
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
    },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(document)),
  );
  const api = createApiClient({ apiBaseUrl: "https://api.example.com" });
  const login = (target: QueryClient) =>
    signIn(
      target,
      api,
      { email, password: "test-only" },
      new AbortController().signal,
    );
  return { api, login };
}

test("a mismatched page leaves the private list key in error without data", async () => {
  const client = new QueryClient();
  const { api, login } = mockSignIn();
  await login(client);
  const key = keys.categoryList({});
  const options = privateQuery(client, key, (signal) =>
    listCategories(api, key[3], signal),
  );
  const page = { data: [], pagination: { offset: 25, limit: 25, total: 1 } };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(page)));

  await expect(client.fetchQuery(options)).rejects.toMatchObject({
    kind: "response",
  });
  expect(client.getQueryState(options.queryKey)).toMatchObject({
    status: "error",
    data: undefined,
  });
  client.clear();
});

test("a new sign-in retires only the original client's scoped category keys", async () => {
  const client = new QueryClient();
  const independent = new QueryClient();
  const key = keys.categoryList({});
  const { login } = mockSignIn();
  await login(client);
  await login(independent);
  const previous = scoped(client, key);
  expect(previous).toEqual(["private", expect.any(Number), ...key]);
  client.setQueryData(previous, "old");
  independent.setQueryData(scoped(independent, key), "independent");
  await login(client);
  expect(scoped(client, key)).not.toEqual(previous);
  expect(client.getQueryState(previous)).toBeUndefined();
  expect(independent.getQueryData(scoped(independent, key))).toBe(
    "independent",
  );
  client.clear();
  independent.clear();
});
