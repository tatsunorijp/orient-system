import { afterEach, expect, test, vi } from "vitest";
import { createApiClient, isRecord } from "./client";

const request = createApiClient({ apiBaseUrl: "https://api.example.com" });
const get = { method: "GET", signal: new AbortController().signal } as const;
const path = "/api/v1/example";
const decode = (data: unknown) =>
  isRecord(data) && typeof data.count === "number" ? data.count : undefined;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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
      signal: expect.any(AbortSignal),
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

test("normalizes the native login denial without leaking response fields", async () => {
  const body = {
    code: "INVALID_EMAIL_OR_PASSWORD",
    message: "Invalid email or password",
  };
  const fetch = vi.fn().mockResolvedValue(
    Response.json(body, {
      status: 401,
      headers: { "X-Request-Id": "login-id" },
    }),
  );
  vi.stubGlobal("fetch", fetch);
  const pending = request(
    "/api/auth/sign-in/email",
    { ...get, method: "POST" },
    decode,
  );
  await expect(pending).rejects.toMatchObject({
    kind: "http",
    status: 401,
    code: body.code,
    requestId: "login-id",
    message: "API http failure",
  });
  expect(fetch).toHaveBeenCalledOnce();
});

test.each([
  { code: "private message", message: "secret" },
  { code: "UNKNOWN", message: { secret: true } },
  { error: null, code: "SESSION_EXPIRED", message: "secret" },
  { error: { code: 123, requestId: "private details", message: "secret" } },
  null,
])("discards malformed error fields in %j", async (body) => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json(body, { status: 400 })),
  );
  await expect(request(path, get, decode)).rejects.toMatchObject({
    kind: "http",
    status: 400,
    code: undefined,
    requestId: undefined,
    message: "API http failure",
  });
});

test("bounds a stalled POST without retrying or aborting the caller", async () => {
  vi.useFakeTimers();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockReturnValue(new Promise(() => {}));
  vi.stubGlobal("fetch", fetch);
  const pending = request(path, { ...get, method: "POST" }, decode);
  const check = expect(pending).rejects.toMatchObject({ kind: "timeout" });
  await vi.advanceTimersByTimeAsync(14_999);
  const signal = fetch.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await check;
  expect(signal?.aborted).toBe(true);
  expect(get.signal.aborted).toBe(false);
  expect(fetch).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

test.each(["timeout", "cancelled"] as const)(
  "handles %s during a JSON read",
  async (kind) => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const response = Response.json({ count: 1 });
    const json = vi
      .spyOn(response, "json")
      .mockReturnValue(new Promise(() => {}));
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetch);
    const pending = request(
      path,
      { ...get, signal: controller.signal, timeoutMs: 50 },
      decode,
    );
    const check = expect(pending).rejects.toMatchObject({ kind });
    await vi.advanceTimersByTimeAsync(1);
    expect(json).toHaveBeenCalledOnce();
    if (kind === "cancelled") controller.abort(new Error("private details"));
    else await vi.advanceTimersByTimeAsync(49);
    await check;
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  },
);

test("detaches the caller and clears the deadline on completion", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(Response.json({ count: 1 }));
  vi.stubGlobal("fetch", fetch);
  await request(path, { ...get, signal: controller.signal }, decode);
  controller.abort();
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

test.each(["GET", "POST", "PUT", "PATCH", "DELETE"] as const)(
  "encodes listing parameters independently of the %s path",
  async (method) => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(Response.json({ count: 5 }));
    vi.stubGlobal("fetch", fetch);
    const options =
      method === "PUT" || method === "PATCH" || method === "POST"
        ? { method, json: { count: 5 } }
        : { method };
    await expect(
      request(
        path,
        {
          ...get,
          ...options,
          query: {
            page: 2,
            search: "../ ?#&=+café",
            active: false,
            sort: ["name", "-id"],
            unused: undefined,
            "a&b": "",
          },
        },
        decode,
      ),
    ).resolves.toBe(5);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      "https://api.example.com/api/v1/example?page=2&search=..%2F+%3F%23%26%3D%2Bcaf%C3%A9&active=false&sort=name&sort=-id&a%26b=",
    );
    expect(init).toMatchObject({
      method,
      redirect: "error",
      credentials: "include",
      body: "json" in options ? '{"count":5}' : undefined,
    });
  },
);

test("only accepts an empty successful response when the operation declares it", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(""))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json(null))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", fetch);
  const options = { ...get, method: "DELETE" } as const;
  await expect(request(path, options, "empty")).resolves.toBeUndefined();
  await expect(request(path, options, "empty")).resolves.toBeUndefined();
  await expect(request(path, options, decode)).rejects.toMatchObject({
    kind: "response",
  });
  await expect(request(path, options, "empty")).rejects.toMatchObject({
    kind: "response",
  });
  await expect(request(path, options, "empty")).rejects.toMatchObject({
    kind: "http",
    status: 403,
  });
});

test("rejects invalid methods, bodies, non-finite values and raw query strings before fetch", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const extra of [
    { method: "TRACE" },
    { json: {} },
    { method: "DELETE", json: {} },
    { method: "PATCH" },
    { method: "PUT", json: null },
    { method: "POST", json: [] },
    { query: { page: NaN } },
    { query: { key: {} } },
  ]) {
    await expect(
      request(path, { ...get, ...(extra as object) }, decode),
    ).rejects.toMatchObject({ kind: "request" });
  }
  for (const destination of [
    path + "?search=x",
    "/api//evil",
    "/api/x\\..\\y",
    "/api/./y",
    "/api/%252e%252e/z",
  ])
    await expect(request(destination, get, decode)).rejects.toMatchObject({
      kind: "request",
    });
  for (const apiBaseUrl of [
    "http://example.com",
    "https://name@example.com",
    "https://example.com/api",
    "invalid",
  ])
    await expect(
      createApiClient({ apiBaseUrl })(path, get, decode),
    ).rejects.toMatchObject({ kind: "request" });
  expect(fetch).not.toHaveBeenCalled();
});
