import { afterEach, expect, test, vi } from "vitest";
import { ApiError, createApiClient, isRecord } from "./client";
import type { DeleteWrite, JsonWrite } from "./keyed";

const apiBaseUrl = "https://api.example.com";
const request = createApiClient({ apiBaseUrl });
const path = "/api/v1/admin/categories";
const id = "83564a83-2403-4169-9ee6-a64a55384269";
const item = `${path}/${id}` as const;
const decode = (body: unknown) =>
  isRecord(body) && typeof body.count === "number" ? body.count : undefined;
const create = { method: "POST", path, json: { name: "A" }, decode } as const;
const edit = {
  method: "PATCH",
  path: item,
  json: { expectedVersion: 2, name: "B" },
  decode,
} as const;
const remove = {
  method: "DELETE",
  path: item,
  query: { expectedVersion: 2 },
  decode: "empty",
} as const;
const signal = new AbortController().signal;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("snapshots JSON, destination, status and decoder before dispatch and reuses one secure key", async () => {
  const random = vi.spyOn(crypto, "randomUUID");
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () =>
      Response.json({ count: 3 }, { status: 200 }),
    );
  vi.stubGlobal("fetch", fetch);
  const json = {
    expectedVersion: 4,
    values: [null, { name: "before" }],
    omitted: undefined,
  };
  const write: JsonWrite<number> = {
    method: "PATCH",
    path: item,
    json,
    decode,
  };
  const prepared = request.prepareWrite(write);
  json.values.length = 0;
  json.expectedVersion++;
  write.path = `${path}/different`;
  write.decode = () => 9;
  Object.assign(write, { method: "POST", timeoutMs: -1 });
  for (let i = 0; i < 3; i++)
    await expect(prepared.send(signal)).resolves.toBe(3);
  expect(random).toHaveBeenCalledOnce();
  const key = random.mock.results[0]?.value;
  expect(key).toMatch(
    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
  );
  expect(fetch).toHaveBeenCalledTimes(3);
  for (const [url, init] of fetch.mock.calls) {
    expect(String(url)).toBe(apiBaseUrl + item);
    expect(init).toEqual({
      method: "PATCH",
      body: '{"expectedVersion":4,"values":[null,{"name":"before"}]}',
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      credentials: "include",
      cache: "no-store",
      redirect: "error",
      signal: expect.any(AbortSignal),
    });
  }
});

test("keeps the original DELETE query and sends no JSON header or body", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetch);
  const version: [number] = [2];
  const write: DeleteWrite = { ...remove, query: { expectedVersion: version } };
  const prepared = request.prepareWrite(write);
  await prepared.send(signal);
  version.push(3);
  write.query.expectedVersion = 8;
  await prepared.send(signal);
  const headers = fetch.mock.calls[0]?.[1]?.headers;
  expect(headers).toEqual({ "Idempotency-Key": expect.any(String) });
  for (const [url, init] of fetch.mock.calls) {
    expect(String(url)).toBe(apiBaseUrl + item + "?expectedVersion=2");
    expect(init).toMatchObject({ method: "DELETE", headers, body: undefined });
  }
});

test("only opted-in writes carry a key, including distinct actions with identical inputs", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () =>
      Response.json({ count: 0 }, { status: 201 }),
    );
  vi.stubGlobal("fetch", fetch);
  await request(path, { signal, method: "GET" }, decode);
  await request("/api/auth/sign-out", { signal, method: "POST" }, decode);
  await request(path, { signal, method: "POST", json: {} }, decode);
  for (let i = 0; i < 2; i++)
    await expect(request.prepareWrite(create).send(signal)).resolves.toBe(0);
  const keys = fetch.mock.calls.map(([, init]) =>
    new Headers(init?.headers).get("Idempotency-Key"),
  );
  expect(keys).toEqual([
    null,
    null,
    null,
    expect.any(String),
    expect.any(String),
  ]);
  expect(keys[3]).not.toBe(keys[4]);
});

test("accepts Catalog UUID versions 1–8 in both cases, variant digits 8/9/a/b, Nil and lowercase Max", () => {
  const ids = [
    "00000000-0000-0000-0000-000000000000",
    "ffffffff-ffff-ffff-ffff-ffffffffffff",
  ];
  for (const version of "12345678") {
    for (const variant of "89ab") {
      const value = `83564a83-2403-${version}169-${variant}ee6-a64a55384269`;
      ids.push(value, value.toUpperCase());
    }
  }
  for (const value of ids) {
    const target = `${path}/${value}` as const;
    expect(request.prepareWrite({ ...edit, path: target }).method).toBe(
      "PATCH",
    );
    expect(request.prepareWrite({ ...remove, path: target }).method).toBe(
      "DELETE",
    );
  }
});

test("rejects invalid Catalog IDs and malformed item paths before generating a key or fetching", () => {
  const random = vi.spyOn(crypto, "randomUUID");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const value of [
    ...[..."09abcdef"].map((version) => id.replace("-4169", `-${version}169`)),
    ...[..."01234567cdef"].map((variant) =>
      id.replace("-9ee6", `-${variant}ee6`),
    ),
    "00000000-0000-0000-0000-000000000001",
    "ffffffff-ffff-ffff-ffff-fffffffffffe",
    "FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF",
    "Ffffffff-ffff-ffff-ffff-ffffffffffff",
    "",
    id.slice(1),
    id.replaceAll("-", ""),
    id.replace("a", "g"),
    id + "/",
    "/" + id,
    id + "/extra",
    "../" + id,
    id + "?expectedVersion=1",
    id + "#fragment",
    id.replace("-", "%2D"),
    id + "\n",
  ]) {
    const target = `${path}/${value}` as const;
    expect(() => request.prepareWrite({ ...edit, path: target })).toThrow(
      "API request failure",
    );
    expect(() => request.prepareWrite({ ...remove, path: target })).toThrow(
      "API request failure",
    );
  }
  expect(random).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

test("rejects invalid contracts and serialization before UUID generation or dispatch", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const random = vi.spyOn(crypto, "randomUUID");
  const cyclic = { self: {} };
  cyclic.self = cyclic;
  for (const input of [
    { ...create, method: "GET" },
    { ...create, method: "PUT" },
    { ...create, method: "PATCH" },
    { ...create, path: item },
    { ...edit, path },
    { ...remove, path },
    { ...edit, method: "PUT" },
    { ...edit, method: "GET" },
    { ...edit, path: "/api/v1/admin/users/" + id },
    { ...remove, path: "/api/v1/admin/users/" + id },
    { ...create, path: "/api/auth/sign-in/email" },
    { ...create, path: "/api/v1/admin/session" },
    { ...create, path: "/api/v1/admin/users/" + id },
    { ...create, path: path + "?x=1" },
    { ...create, headers: { "Idempotency-Key": id } },
    { ...create, headers: { Authorization: "x" } },
    { ...create, decode: "empty" },
    { ...create, query: { a: 1 } },
    { ...create, timeoutMs: 0 },
    { ...create, json: undefined },
    { ...create, json: cyclic },
    { ...create, json: { value: BigInt(1) } },
    { ...remove, query: {} },
    { ...remove, query: { expectedVersion: [1, 2] } },
    { ...remove, query: { expectedVersion: 0 } },
    { ...remove, path: path + "/anything" },
    { ...remove, json: {} },
    { ...remove, decode },
  ]) {
    // Deliberately bypass static checks to exercise the runtime boundary.
    // @ts-expect-error Invalid combinations cannot be sent through the typed API.
    expect(() => request.prepareWrite(input)).toThrow(ApiError);
  }
  expect(random).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

test.each([
  undefined,
  () => "invalid",
  () => "83564a83-2403-7169-9ee6-a64a55384269",
  () => "00000000-0000-0000-0000-000000000000",
  () => "ffffffff-ffff-ffff-ffff-ffffffffffff",
])("fails closed without a working secure generator", (randomUUID) => {
  vi.stubGlobal("crypto", { randomUUID });
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect(() => request.prepareWrite(create)).toThrow("API request failure");
  expect(fetch).not.toHaveBeenCalled();
});

test("refuses mismatched successes, malformed documents and decoder exceptions", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const noisy = new Response(null, { status: 204 });
  vi.spyOn(noisy, "text").mockResolvedValue("unexpected");
  for (const response of [
    Response.json({ count: 1 }),
    new Response(null, { status: 204 }),
    Response.json({ count: "wrong" }, { status: 201 }),
    new Response("{}", { status: 201 }),
    new Response("{", {
      status: 201,
      headers: { "Content-Type": "application/json" },
    }),
  ]) {
    fetch.mockResolvedValueOnce(response);
    await expect(
      request.prepareWrite(create).send(signal),
    ).rejects.toMatchObject({ kind: "response" });
  }
  for (const response of [new Response(""), noisy]) {
    fetch.mockResolvedValueOnce(response);
    await expect(
      request.prepareWrite(remove).send(signal),
    ).rejects.toMatchObject({ kind: "response" });
  }
  fetch.mockResolvedValueOnce(
    Response.json({}, { status: 201, headers: { "X-Request-Id": id } }),
  );
  const write = request.prepareWrite({
    ...create,
    decode: () => {
      throw new Error("private");
    },
  });
  await expect(write.send(signal)).rejects.toMatchObject({
    kind: "response",
    requestId: id,
    message: "API response failure",
  });
});
