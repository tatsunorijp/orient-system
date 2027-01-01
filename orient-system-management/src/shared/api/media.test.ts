import { afterEach, expect, test, vi } from "vitest";
import { createApiClient } from "./client";
import { maxMediaBytes, mediaPath, productsPath } from "./catalog";
const api = createApiClient({ apiBaseUrl: "https://api.example.com" });
const signal = new AbortController().signal;
const id = "715aa502-3805-4b2b-9acd-53ec251462d1";
const file = new Blob(["original"], { type: "image/webp" });
const upload = {
  method: "POST",
  path: mediaPath,
  file,
  decode: () => true,
} as const;
const remove = {
  method: "DELETE",
  path: `${mediaPath}/a.b~c`,
  decode: "empty",
} as const;
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("seals the multipart file, filename and key, leaving the boundary to Fetch", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => Response.json({}, { status: 201 }));
  vi.stubGlobal("fetch", fetch);
  const input = { ...upload };
  const prepared = api.prepareWrite(input);
  input.file = new Blob(["different"], { type: "image/png" });
  await prepared.send(signal);
  await prepared.send(signal);
  const keys = new Set();
  for (const [url, init] of fetch.mock.calls) {
    expect(String(url)).toBe(api.apiBaseUrl + mediaPath);
    const headers = new Headers(init?.headers);
    expect(headers.has("Content-Type")).toBe(false);
    keys.add(headers.get("Idempotency-Key"));
    const body = init?.body;
    if (!(body instanceof FormData)) throw Error();
    expect([...body.keys()]).toEqual(["file"]);
    const part = body.get("file");
    if (!(part instanceof File)) throw Error();
    expect([part.name, part.type, await part.text()]).toEqual([
      "product.webp",
      file.type,
      "original",
    ]);
  }
  expect(keys.size).toBe(1);
  fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await api.prepareWrite(remove).send(signal);
  const call = fetch.mock.calls[2];
  expect(String(call?.[0])).toBe(api.apiBaseUrl + remove.path);
  expect(call?.[1]?.body).toBeUndefined();
  expect(keys.has(new Headers(call?.[1]?.headers).get("Idempotency-Key"))).toBe(
    false,
  );
});
test("preflights only supported media and product contracts before key generation", () => {
  const random = vi.spyOn(crypto, "randomUUID");
  for (const value of [
    { ...upload, json: {} },
    { ...upload, query: {} },
    { ...upload, file: new Blob() },
    { ...upload, file: new Blob(["x"], { type: "image/gif" }) },
    {
      ...upload,
      file: new Blob([new Uint8Array(maxMediaBytes + 1)], {
        type: "image/jpeg",
      }),
    },
    { ...upload, path: productsPath },
    { ...remove, query: { expectedVersion: 1 } },
    { ...remove, json: {} },
    { ...remove, file },
    { ...remove, path: mediaPath },
    ...[
      ".",
      "..",
      "a/b",
      "key?x",
      "%2e",
      "a#b",
      "a ".repeat(5),
      "a".repeat(1025),
    ].map((key) => ({ ...remove, path: mediaPath + "/" + key })),
    { ...remove, path: productsPath + "/" + id },
    {
      ...upload,
      file: undefined,
      path: productsPath,
      json: { description: "🍵".repeat(2048) },
    },
  ]) {
    // @ts-expect-error Malformed inputs exercise the runtime allowlist.
    expect(() => api.prepareWrite(value)).toThrow();
  }
  expect(random).not.toHaveBeenCalled();
});
test("authenticated images reject bad paths, sizes, status, MIME and stalled bodies", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  for (const key of [
    "",
    "..",
    ".",
    "a/b",
    "a%2Eb",
    "a?x",
    "https://example.org",
  ])
    await expect(api.preview(key, signal)).rejects.toMatchObject({
      kind: "request",
    });
  expect(fetch).not.toHaveBeenCalled();
  const headers = { "Content-Type": "image/png" };
  fetch.mockResolvedValueOnce(new Response("bytes", { headers }));
  expect(await (await api.preview("a.b~c", signal)).text()).toBe("bytes");
  expect(String(fetch.mock.calls[0]?.[0])).toBe(api.apiBaseUrl + remove.path);
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({
    credentials: "include",
    cache: "no-store",
    redirect: "error",
    method: "GET",
  });
  for (const response of [
    new Response("x"),
    new Response("", { headers }),
    new Response("x", { status: 206, headers }),
    new Response("x", { headers: { ...headers, "Content-Length": "4" } }),
    new Response(new Uint8Array(maxMediaBytes + 1), { headers }),
  ]) {
    fetch.mockResolvedValueOnce(response);
    await expect(api.preview(id, signal)).rejects.toMatchObject({
      kind: "response",
    });
  }
  fetch.mockResolvedValueOnce(
    Response.json(
      { error: { code: "NOT_FOUND", requestId: id, message: "Missing" } },
      { status: 404, headers: { "X-Request-Id": id } },
    ),
  );
  await expect(api.preview(id, signal)).rejects.toMatchObject({
    kind: "http",
    format: "application",
    code: "NOT_FOUND",
  });
  vi.useFakeTimers();
  const cancel = vi.fn();
  fetch.mockResolvedValueOnce(
    new Response(new ReadableStream({ cancel }), { headers }),
  );
  const result = expect(api.preview(id, signal, 10)).rejects.toMatchObject({
    kind: "timeout",
  });
  await vi.advanceTimersByTimeAsync(10);
  await result;
  expect(cancel).toHaveBeenCalledOnce();
});
