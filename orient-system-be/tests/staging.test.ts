import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import {
  selection,
  checkRemote,
  remoteCredentials,
  wranglerEnvironment,
} from "../infrastructure/scripts/target.ts";
import {
  checkBucket,
  stagingInventory,
  stagingTarget,
  example,
  requireRemoteStaging,
} from "../infrastructure/scripts/staging-target.ts";

import {
  layout,
  releaseTarget,
  uploadedVersion,
  verifyBindings,
} from "../infrastructure/scripts/release-target.ts";

const select = (instance: string, env = "staging") =>
  selection(["--instance", instance, "--env", env]);
const target = select("sample");
const inventory = {
  ORIENT_STAGING_CURRENCY: "USD",
  ORIENT_STAGING_MEDIA_BUCKET: "orient-sample-staging-media",
  ORIENT_STAGING_MEDIA_CREATED: "2026-12-10T12:00:00Z",
  ORIENT_STAGING_MEDIA_JURISDICTION: "default",
  ORIENT_STAGING_ACCOUNT_ID: "a".repeat(32),
  ORIENT_STAGING_DATABASE_ID: crypto.randomUUID(),
  ORIENT_STAGING_ZONE: "sample.example.org",
};
const pins = stagingInventory(inventory);
function manifest() {
  return JSON.parse(
    readFileSync("infrastructure/cloudflare/staging.example.json", "utf8")
      .replaceAll("<instance>", target.instance)
      .replaceAll("<currency>", pins.currency)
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
    { vars: { ...config.vars, CURRENCY: "PYG" } },
    { vars: { ...config.vars, CURRENCY: undefined } },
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
    { currency: "ZZZ" as typeof pins.currency },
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

const stagingEnv = {
  CLOUDFLARE_ACCOUNT_ID: pins.account,
  ORIENT_STAGING_API_TOKEN: "test",
};

test("allows the example only for local validation and refuses remote execution in CI or without a terminal", () => {
  const preview = stagingTarget(select("example"), example);
  expect(preview.preview).toBe(true);
  expect(preview.config).toMatchObject({ vars: { CURRENCY: "PYG" } });
  expect(() => stagingTarget(select("example"), pins)).toThrow();
  expect(() => stagingTarget(select("example"), example, manifest())).toThrow();
  expect(() => requireRemoteStaging(true, false, true, stagingEnv)).toThrow();
  expect(() => requireRemoteStaging(false, true, true, stagingEnv)).toThrow();
  expect(() => requireRemoteStaging(false, false, false, stagingEnv)).toThrow();
  expect(() => requireRemoteStaging(false, false, true, {})).toThrow();
});

test("isolates Wrangler from unrelated settings and selects only the intended token", () => {
  const env = {
    ...stagingEnv,
    PATH: "/bin",
    HOME: "/home/example",
    TMPDIR: "/tmp",
    OTHER_SECRET: "unrelated",
    WRANGLER_SEND_METRICS: "true",
  };
  expect(wranglerEnvironment(env)).toEqual({
    PATH: env.PATH,
    HOME: env.HOME,
    TMPDIR: env.TMPDIR,
    WRANGLER_SEND_METRICS: "false",
    CLOUDFLARE_CF_FETCH_ENABLED: "false",
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
  });
  expect(requireRemoteStaging(false, false, true, env)).toEqual({
    CLOUDFLARE_ACCOUNT_ID: pins.account,
    CLOUDFLARE_API_TOKEN: "test",
  });
  const production = {
    CLOUDFLARE_ACCOUNT_ID: pins.account,
    CLOUDFLARE_API_TOKEN: "other",
  };
  expect(remoteCredentials("production", production)).toEqual(production);
  expect(() =>
    remoteCredentials("production", { ...env, ...production }),
  ).toThrow();
  for (const token of [undefined, "", " "])
    expect(() =>
      remoteCredentials("staging", { ...env, ORIENT_STAGING_API_TOKEN: token }),
    ).toThrow();
});

test("rejects competing Cloudflare credentials, profiles, aliases and API overrides", () => {
  for (const name of [
    "CLOUDFLARE_API_TOKEN",
    "CLOUDFLARE_API_KEY",
    "CLOUDFLARE_EMAIL",
    "CF_API_TOKEN",
    "CF_API_KEY",
    "CF_EMAIL",
    "CF_ACCOUNT_ID",
    "CLOUDFLARE_AUTH_PROFILE",
    "CLOUDFLARE_CONFIG_FILE",
    "WRANGLER_PROFILE",
    "CLOUDFLARE_API_HEADERS",
    "CLOUDFLARE_API_BASE_URL",
    "CF_API_BASE_URL",
    "WRANGLER_API_ENVIRONMENT",
    "WRANGLER_AUTH_URL",
    "CLOUDFLARE_ENV",
    "CLOUDFLARE_COMPLIANCE_REGION",
    "WRANGLER_CF_AUTHORIZATION_TOKEN",
  ]) {
    const overrides = { [name]: "unrelated" };
    expect(() =>
      requireRemoteStaging(false, false, true, { ...stagingEnv, ...overrides }),
    ).toThrow("Conflicting Cloudflare environment");
    if (name !== "CLOUDFLARE_API_TOKEN")
      expect(() =>
        remoteCredentials("production", {
          CLOUDFLARE_ACCOUNT_ID: pins.account,
          CLOUDFLARE_API_TOKEN: "other",
          ...overrides,
        }),
      ).toThrow("Conflicting Cloudflare environment");
  }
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

test("MEDIA-15 only the independently pinned private staging bucket is admitted", async () => {
  const config = manifest();
  const [binding] = config.r2_buckets;
  const staging = stagingTarget(target, pins, config);
  expect(binding).toEqual({
    bucket_name: pins.bucket,
    binding: "MEDIA",
    jurisdiction: "default",
  });
  for (const r2_buckets of [
    undefined,
    [],
    [binding, binding],
    ...[
      { bucket_name: "shared" },
      { bucket_name: "orient-sample-production-media" },
      { remote: true },
      { binding: "OTHER" },
      { jurisdiction: "eu" },
      { preview_bucket_name: pins.bucket },
    ].map((change) => [{ ...binding, ...change }]),
  ])
    expect(() =>
      stagingTarget(target, pins, { ...config, r2_buckets }),
    ).toThrow();
  for (const change of [
    { bucket: undefined },
    { bucket: "orient-another-staging-media" },
    { created: undefined },
    { jurisdiction: undefined },
    { unexpected: true },
  ])
    expect(() =>
      stagingTarget(target, { ...pins, ...change } as typeof pins, config),
    ).toThrow();
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const verify = () => checkBucket(staging, "test");
  const result = {
    name: pins.bucket,
    jurisdiction: "default",
    creation_date: pins.created,
  };
  await expect(
    checkBucket(stagingTarget(select("example"), example), "test"),
  ).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  for (const change of [
    { name: "production" },
    { jurisdiction: "eu" },
    { creation_date: example.created },
  ]) {
    fetch.mockResolvedValueOnce(
      Response.json({ success: true, result: { ...result, ...change } }),
    );
    await expect(verify()).rejects.toThrow();
  }
  fetch.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(verify()).rejects.toThrow();
  fetch.mockResolvedValueOnce(Response.json({ success: true, result }));
  await expect(verify()).resolves.toBeUndefined();
  expect(fetch).toHaveBeenLastCalledWith(
    "https://api.cloudflare.com/client/v4/accounts/" +
      pins.account +
      "/r2/buckets/" +
      pins.bucket,
    expect.objectContaining({
      redirect: "error",
      headers: {
        "cf-r2-jurisdiction": "default",
        Authorization: "Bearer test",
      },
    }),
  );
});

test("a release requires an approved layout, target, distinct Workers and current review", () => {
  const data = {
    instance: "sample",
    inventory,
    manifest: manifest(),
    apiId: "b".repeat(32),
    managerId: "c".repeat(32),
    reviewUntil: "2027-01-10T12:00:00Z",
    layout: layout(),
  };
  const current = Date.parse(data.reviewUntil) - 1;
  for (const change of [
    { layout: "different" },
    { instance: "example" },
    { managerId: data.apiId },
    { manifest: { ...manifest(), workers_dev: true } },
    { inventory: { ...inventory, ORIENT_STAGING_ZONE: "other.org" } },
  ])
    expect(() => releaseTarget({ ...data, ...change }, current)).toThrow();
  expect(() => releaseTarget(data, current + 1)).toThrow();
  const release = releaseTarget(data, current);
  const bindings = [
    { name: "ENVIRONMENT", type: "plain_text", text: "staging" },
    { name: "MANAGER_ORIGIN", type: "plain_text", text: release.managerOrigin },
    { name: "API_ORIGIN", type: "plain_text", text: release.apiOrigin },
    { name: "DB", type: "d1", id: pins.database },
    { name: "BETTER_AUTH_SECRET", type: "secret_text" },
  ];
  verifyBindings(release, bindings);
  expect(() => verifyBindings(release, bindings, true)).toThrow();
  expect(() => verifyBindings(release, bindings.slice(0, -1))).toThrow();
  expect(() =>
    verifyBindings(release, [
      ...bindings,
      { name: "MEDIA", type: "r2_bucket", bucket_name: "other" },
    ]),
  ).toThrow();
  expect(() =>
    verifyBindings(
      release,
      bindings.map((b) =>
        b.name === "DB" ? { ...b, id: crypto.randomUUID() } : b,
      ),
    ),
  ).toThrow();
  verifyBindings(
    release,
    [
      ...bindings,
      { name: "MEDIA", type: "r2_bucket", bucket_name: pins.bucket },
      { name: "CURRENCY", type: "plain_text", text: pins.currency },
    ],
    true,
  );
});

test("activate exactly one version from the expected Worker without preview URLs", () => {
  const id = "c".repeat(32);
  const receipt = {
    type: "version-upload",
    worker_name: "test",
    worker_tag: id,
    version_id: crypto.randomUUID(),
  };
  const output = JSON.stringify(receipt);
  expect(uploadedVersion(output, "test", id)).toBe(receipt.version_id);
  for (const value of [
    "",
    output + "\n" + output,
    ...[
      { version_id: null },
      { preview_url: "https://preview.example.org" },
      { worker_name: "other" },
      { worker_tag: "other" },
    ].map((change) => JSON.stringify({ ...receipt, ...change })),
  ])
    expect(() => uploadedVersion(value, "test", id)).toThrow();
});
