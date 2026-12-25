import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { selection, checkRemote } from "../infrastructure/scripts/target.ts";
import {
  stagingInventory,
  stagingTarget,
  example,
  requireRemoteStaging,
} from "../infrastructure/scripts/staging-target.ts";

const select = (instance: string, env = "staging") =>
  selection(["--instance", instance, "--env", env]);
const target = select("sample");
const pins = stagingInventory({
  ORIENT_STAGING_ACCOUNT_ID: "a".repeat(32),
  ORIENT_STAGING_DATABASE_ID: crypto.randomUUID(),
  ORIENT_STAGING_ZONE: "sample.example.org",
});
function manifest() {
  return JSON.parse(
    readFileSync("infrastructure/cloudflare/staging.example.json", "utf8")
      .replaceAll("<instance>", target.instance)
      .replaceAll("<zone>", pins.zone)
      .replaceAll("<account-id>", pins.account)
      .replaceAll("<database-id>", pins.database),
  );
}

afterEach(() => vi.unstubAllGlobals());

test("requires a private, exact staging manifest bound to an independent installation inventory", () => {
  const config = manifest();
  const staging = stagingTarget(target, pins, config);
  expect(staging.db.database_id).toBe(pins.database);
  expect(staging.apiOrigin).toBe("https://api-staging.sample.example.org");
  expect(staging.managerOrigin).toBe(
    "https://manager-staging.sample.example.org",
  );
  expect(staging.db.remote).toBe(true);
  for (const override of [
    { name: "production" },
    { account_id: "b".repeat(32) },
    { routes: [{ pattern: "api.sample.example.org", custom_domain: true }] },
    { workers_dev: true },
    { preview_urls: true },
    { build: { command: "unexpected" } },
    { vars: { ...config.vars, ENVIRONMENT: "production" } },
    {
      vars: { ...config.vars, MANAGER_ORIGIN: "https://attacker.example.org" },
    },
    { vars: { ...config.vars, BETTER_AUTH_SECRET: "do-not-embed" } },
    ...[
      { binding: "OTHER" },
      { database_id: crypto.randomUUID() },
      { database_name: "sample-production" },
      { remote: false },
      { migrations_dir: "elsewhere" },
    ].map((change) => ({
      d1_databases: [{ ...config.d1_databases[0], ...change }],
    })),
  ])
    expect(() =>
      stagingTarget(target, pins, { ...config, ...override }),
    ).toThrow();
  for (const wrong of [
    select("demo"),
    select("sample", "local"),
    select("sample", "production"),
    select("another"),
    select("x".repeat(41)),
  ])
    expect(() => stagingTarget(wrong, pins, config)).toThrow();
  for (const change of [
    { account: example.account },
    { database: example.database },
    { database: "11111111-1111-4111-8111-111111111111" },
    { zone: "localhost" },
    { zone: "test.invalid" },
    { zone: "example.org/anything" },
    { zone: "bad.example.org\nX-Test" },
  ])
    expect(() =>
      stagingTarget(target, { ...pins, ...change }, config),
    ).toThrow();
  expect(() => stagingInventory({})).toThrow();
  expect(() => stagingTarget(target, pins)).toThrow();
});

test("allows the example only for local validation and refuses remote execution in CI or without a terminal", () => {
  const preview = stagingTarget(select("example"), example);
  expect(preview.preview).toBe(true);
  expect(() => stagingTarget(select("example"), pins)).toThrow();
  expect(() => stagingTarget(select("example"), example, manifest())).toThrow();
  expect(() => requireRemoteStaging(true, false, true, "test")).toThrow();
  expect(() => requireRemoteStaging(false, true, true, "test")).toThrow();
  expect(() => requireRemoteStaging(false, false, false, "test")).toThrow();
  expect(() => requireRemoteStaging(false, false, true)).toThrow();
  expect(requireRemoteStaging(false, false, true, "test")).toBe("test");
});

test("requires Cloudflare to confirm the exact D1 UUID and name and refuses redirects", async () => {
  const { db } = stagingTarget(target, pins, manifest());
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const verify = () => checkRemote(pins.account, "test", db);
  const expected = { uuid: db.database_id, name: db.database_name };
  for (const change of [
    { uuid: crypto.randomUUID() },
    { name: "production" },
  ]) {
    fetch.mockResolvedValueOnce(
      Response.json({ success: true, result: { ...expected, ...change } }),
    );
    await expect(verify()).rejects.toThrow();
  }
  fetch.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(verify()).rejects.toThrow();
  fetch.mockResolvedValueOnce(
    Response.json({ success: true, result: expected }),
  );
  await expect(verify()).resolves.toBeUndefined();
  expect(fetch).toHaveBeenLastCalledWith(
    "https://api.cloudflare.com/client/v4/accounts/" +
      pins.account +
      "/d1/database/" +
      pins.database,
    expect.objectContaining({ redirect: "error" }),
  );
});
