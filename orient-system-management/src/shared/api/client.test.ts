import { afterEach, expect, test, vi } from "vitest";
import { createApiClient, isRecord } from "./client";

const request = createApiClient({ apiBaseUrl: "https://api.example.com" });
const get = { method: "GET", signal: new AbortController().signal } as const;
const path = "/api/v1/example";
const decode = (data: unknown) =>
  isRecord(data) && typeof data.count === "number" ? data.count : undefined;

afterEach(() => vi.unstubAllGlobals());

test("rejects destinations outside the API path before sending credentials", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const destination of [
    "https://api.example.com/api/test",
    "https://example.org/api/test",
    "//example.org/api/test",
    "/\\example.org",
    "/api/../private",
    "/api/%2e%2e/private",
    "/api/host%2f%2fevil",
    "/api/test#frag",
    "/other",
  ]) {
    await expect(request(destination, get, decode)).rejects.toMatchObject({
      kind: "request",
    });
  }
  expect(fetch).not.toHaveBeenCalled();
});

test("forwards the signal and includes cookies without a body or extra headers on private reads", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ count: 0 }));
  vi.stubGlobal("fetch", fetch);
  await expect(request(path, get, decode)).resolves.toBe(0);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    new URL("https://api.example.com" + path),
    {
      ...get,
      body: undefined,
      headers: undefined,
      credentials: "include",
      cache: "no-store",
      redirect: "error",
    },
  );
});

test("adds JSON headers only with a JSON body, without assuming an envelope", async () => {
  const fetch = vi
    .fn()
    .mockImplementation(async () => Response.json({ count: 1 }));
  vi.stubGlobal("fetch", fetch);
  await request(path, { ...get, method: "POST" }, decode);
  await request(path, { ...get, method: "PATCH", json: { count: 1 } }, decode);
  expect(fetch.mock.calls[0]?.[1].headers).toBeUndefined();
  expect(fetch.mock.calls[1]?.[1]).toMatchObject({
    headers: { "Content-Type": "application/json" },
    body: '{"count":1}',
  });
});

test("distinguishes unexpected success documents from transport failure", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json(
        { data: { count: 1 } },
        { headers: { "X-Request-Id": "lookup" } },
      ),
    )
    .mockResolvedValueOnce(
      new Response("bad", { headers: { "Content-Type": "application/json" } }),
    )
    .mockResolvedValueOnce(new Response("server text"))
    .mockRejectedValueOnce(new TypeError("unavailable"));
  vi.stubGlobal("fetch", fetch);
  await expect(request(path, get, decode)).rejects.toMatchObject({
    kind: "response",
    status: 200,
    requestId: "lookup",
  });
  await expect(request(path, get, decode)).rejects.toMatchObject({
    kind: "response",
  });
  await expect(request(path, get, decode)).rejects.toMatchObject({
    kind: "response",
  });
  await expect(request(path, get, decode)).rejects.toMatchObject({
    kind: "network",
  });
  expect(fetch).toHaveBeenCalledTimes(4);
});

test("keeps status, retry and correlation metadata but drops raw server messages", async () => {
  const error = {
    code: "RATE_LIMITED",
    requestId: "envelope",
    message: "private details",
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json(
        { error },
        {
          status: 429,
          headers: { "X-Request-Id": "header", "Retry-After": "15" },
        },
      ),
    )
    .mockResolvedValueOnce(Response.json({ error }, { status: 429 }))
    .mockResolvedValueOnce(new Response("offline", { status: 503 }))
    .mockResolvedValueOnce(
      new Response("{", {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
  vi.stubGlobal("fetch", fetch);
  await expect(request(path, get, decode)).rejects.toMatchObject({
    kind: "http",
    status: 429,
    code: "RATE_LIMITED",
    requestId: "header",
    retryAfter: "15",
    message: "API http failure",
  });
  await expect(request(path, get, decode)).rejects.toMatchObject({
    requestId: "envelope",
  });
  await expect(request(path, get, decode)).rejects.toMatchObject({
    kind: "http",
    status: 503,
  });
  await expect(request(path, get, decode)).rejects.toMatchObject({
    kind: "http",
    status: 401,
    code: undefined,
  });
  expect(fetch).toHaveBeenCalledTimes(4);
});

test("rejects obsolete results even when the transport ignores cancellation", async () => {
  const controller = new AbortController();
  const fetch = vi.fn().mockResolvedValue(Response.json({ count: 1 }));
  vi.stubGlobal("fetch", fetch);
  const pending = request(path, { ...get, signal: controller.signal }, decode);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ kind: "cancelled" });
  await expect(
    request(path, { ...get, signal: controller.signal }, decode),
  ).rejects.toMatchObject({ kind: "cancelled" });
  expect(fetch).toHaveBeenCalledOnce();
});
