import { afterEach, expect, test, vi } from "vitest";
import { loadConfig, parseConfig } from "./runtime";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("normalizes an HTTPS origin and retains a non-default port", () => {
  expect(parseConfig({ apiBaseUrl: "https://API.example.com:443/" })).toEqual({
    apiBaseUrl: "https://api.example.com",
  });
  expect(parseConfig({ apiBaseUrl: "https://localhost:8787" }).apiBaseUrl).toBe(
    "https://localhost:8787",
  );
});

test.each([
  undefined,
  null,
  123,
  "",
  "http://localhost:8787",
  "//example.com",
  "https:example.com",
  "https:///host",
  "https://me:secret@example.com",
  "https://@host",
  "https://host/api",
  "https://host/..",
  "https://host/%2e",
  "https://host?",
  "https://host#",
  "https://host:99999",
  "https://host:/",
  "https://host\u0000",
  "https://host\\evil",
  "https://host\n.example.com",
])("rejects unsafe API origin %j", (apiBaseUrl) => {
  expect(() => parseConfig({ apiBaseUrl })).toThrow();
});

test("sends same-origin credentials for Manager configuration and rejects redirects", async () => {
  const config = { apiBaseUrl: "https://localhost:8787" };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(config))
    .mockResolvedValueOnce(new Response("missing", { status: 404 }))
    .mockResolvedValueOnce(new Response("<html>"));
  vi.stubGlobal("fetch", fetch);
  const { signal } = new AbortController();
  await expect(loadConfig(signal)).resolves.toEqual(config);
  expect(fetch).toHaveBeenCalledWith("/config.json", {
    signal: expect.any(AbortSignal),
    mode: "same-origin",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
  await expect(loadConfig(signal)).rejects.toThrow();
  await expect(loadConfig(signal)).rejects.toThrow();
});

test.each(["timeout", "cancelled"] as const)(
  "bounds configuration body reads on %s",
  async (kind) => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const response = Response.json({});
    const read = vi
      .spyOn(response, "json")
      .mockReturnValue(new Promise(() => {}));
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetch);
    const check = expect(
      loadConfig(controller.signal, 25),
    ).rejects.toMatchObject({ kind });
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledOnce();
    if (kind === "cancelled") controller.abort();
    else await vi.advanceTimersByTimeAsync(24);
    await check;
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  },
);
