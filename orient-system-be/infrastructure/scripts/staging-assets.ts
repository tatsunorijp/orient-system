import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { strict as assert } from "node:assert";
import { createTestHarness } from "wrangler";
import type { stagingTarget } from "./staging-target.ts";

type Staging = ReturnType<typeof stagingTarget>;

export function buildManager(
  dir: string,
  target: Staging,
  env: NodeJS.ProcessEnv,
) {
  const manager = resolve("../orient-system-management");
  const assets = join(dir, "manager");
  execFileSync(
    "pnpm",
    [
      "exec",
      "vite",
      "build",
      "--mode",
      "staging",
      "--emptyOutDir",
      "--outDir",
      assets,
    ],
    { cwd: manager, env, stdio: "inherit" },
  );
  assert.deepEqual(readdirSync(assets).sort(), ["assets", "index.html"]);
  for (const file of readdirSync(join(assets, "assets"), {
    withFileTypes: true,
  })) {
    assert(
      file.isFile() && /^[\w-]+-[\w-]{8}\.(js|css|woff2)$/.test(file.name),
      "Unexpected Manager asset",
    );
  }
  const render = (file: string) =>
    target.render(
      readFileSync(join(manager, "infrastructure/cloudflare", file), "utf8"),
    );
  writeFileSync(
    join(assets, "config.json"),
    JSON.stringify({ apiBaseUrl: target.apiOrigin }),
  );
  writeFileSync(join(assets, "_headers"), render("_headers"));
  const config = join(dir, "manager.json");
  writeFileSync(config, render("staging.example.json"));
  return config;
}

// Exercise the Static Assets rules locally. No API Worker or remote binding is loaded.
export async function verifyManager(configPath: string, target: Staging) {
  process.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
  const server = createTestHarness({ workers: [{ configPath }] });
  try {
    await server.listen();
    const response = await server.fetch(target.managerOrigin + "/account", {
      headers: { "Sec-Fetch-Mode": "navigate" },
    });
    assert.equal(response.status, 200, "Direct SPA navigation failed");
    assert.match(response.headers.get("content-type") ?? "", /^text\/html/);
    const csp = response.headers.get("content-security-policy") ?? "";
    assert(
      csp.includes("frame-ancestors 'none'") &&
        csp.includes("connect-src 'self' " + target.apiOrigin),
    );
    assert(!/unsafe-|\*/.test(csp));
    assert.equal(
      response.headers.get("strict-transport-security"),
      "max-age=86400",
    );
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    assert.match(
      response.headers.get("permissions-policy") ?? "",
      /camera=\(\)/,
    );
    assert.match(
      response.headers.get("cache-control") ?? "",
      /must-revalidate/,
    );
    const html = await response.text();
    const config = await server.fetch(target.managerOrigin + "/config.json");
    assert.equal(config.headers.get("cache-control"), "no-store");
    assert.match(
      config.headers.get("content-type") ?? "",
      /^application\/json/,
    );
    assert.deepEqual(await config.json(), { apiBaseUrl: target.apiOrigin });
    for (const [ext, mime] of [
      ["js", /javascript/],
      ["css", /text\/css/],
    ] as const) {
      const path = html
        .match(new RegExp("/assets/[\\w-]+\\." + ext + '"'))?.[0]
        .slice(0, -1);
      assert(path);
      const asset = await server.fetch(target.managerOrigin + path);
      assert.equal(asset.status, 200, "Missing " + ext + " bundle");
      assert.match(asset.headers.get("content-type") ?? "", mime);
      assert.equal(
        asset.headers.get("cache-control"),
        "public, max-age=31536000, immutable",
      );
    }
    console.log(
      "Local SPA, runtime configuration, MIME types, headers and caching verified.",
    );
  } finally {
    await server.close();
  }
}
