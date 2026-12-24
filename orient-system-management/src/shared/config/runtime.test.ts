import { afterEach, expect, test, vi } from "vitest";
import { loadConfig, parseConfig } from "./runtime";

afterEach(() => vi.unstubAllGlobals());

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

test("reads public JSON only from the Manager without credentials or redirects", async () => {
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
    signal,
    mode: "same-origin",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
  });
  await expect(loadConfig(signal)).rejects.toThrow();
  await expect(loadConfig(signal)).rejects.toThrow();
});
