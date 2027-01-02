import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { buildManager } from "./staging-assets.ts";
import { remoteCredentials, selection, wranglerEnvironment } from "./target.ts";
import {
  layout,
  releaseTarget,
  uploadedVersion,
  verifyBindings,
} from "./release-target.ts";

const env = process.env;
let phase = "check release and private inventory";

function prepare() {
  const target = selection(process.argv.slice(3));
  if (target.env !== "staging" || env.CI) throw new Error();
  const data = {
    instance: target.instance,
    inventory: Object.fromEntries(
      [
        "ACCOUNT_ID",
        "DATABASE_ID",
        "ZONE",
        "CURRENCY",
        "MEDIA_BUCKET",
        "MEDIA_CREATED",
        "MEDIA_JURISDICTION",
      ].map((k) => ["ORIENT_STAGING_" + k, env["ORIENT_STAGING_" + k]]),
    ),
    manifest: JSON.parse(readFileSync(target.configPath, "utf8")),
    apiId: env.ORIENT_STAGING_API_ID,
    managerId: env.ORIENT_STAGING_MANAGER_ID,
    reviewUntil: env.ORIENT_STAGING_REVIEW_UNTIL,
    layout: layout(),
  };
  releaseTarget(data);
  writeFileSync("release.private.json", JSON.stringify(data), {
    flag: "wx",
    mode: 0o600,
  });
  console.log(
    "Prepared release.private.json. Verify the inventory before use.",
  );
}

async function run() {
  if (process.argv[2] === "--prepare") return prepare();
  if (
    env.GITHUB_ACTIONS !== "true" ||
    env.GITHUB_EVENT_NAME !== "release" ||
    env.GITHUB_REPOSITORY !== "tatsunorijp/orient-system" ||
    env.GITHUB_REF_TYPE !== "tag" ||
    !/^v\d+\.\d+\.\d+(-rc\.\d+)?$/.test(env.GITHUB_REF_NAME ?? "") ||
    !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? "")
  )
    throw new Error();
  const target = releaseTarget(JSON.parse(env.ORIENT_STAGING_TARGET ?? ""));
  const credentials = remoteCredentials("staging", {
    ...env,
    CLOUDFLARE_ACCOUNT_ID: target.account,
  });
  const message = env.GITHUB_REF_NAME + " " + env.GITHUB_SHA;
  const clean = wranglerEnvironment(env);
  mkdirSync(".wrangler", { recursive: true });
  const dir = mkdtempSync(resolve(".wrangler/release-"));
  try {
    phase = "build Manager";
    const manager = buildManager(dir, target, clean);
    const api = join(dir, "api.json");
    writeFileSync(api, JSON.stringify(target.config));
    const workers = [
      { label: "API", config: api, id: target.apiId },
      { label: "Manager", config: manager, id: target.managerId },
    ].map((w) => ({
      ...w,
      name: z.string().parse(JSON.parse(readFileSync(w.config, "utf8")).name),
      version: "",
    }));
    async function get(path: string): Promise<unknown> {
      const res = await fetch(
        "https://api.cloudflare.com/client/v4/accounts/" +
          target.account +
          "/workers/" +
          path,
        {
          headers: {
            Authorization: "Bearer " + credentials.CLOUDFLARE_API_TOKEN,
          },
          redirect: "error",
          signal: AbortSignal.timeout(12000),
        },
      );
      if (!res.ok) throw new Error();
      return z
        .object({ success: z.literal(true), result: z.unknown() })
        .parse(await res.json()).result;
    }
    async function checkAccess(url: string) {
      const res = await fetch(url, {
        redirect: "manual",
        headers: { Accept: "text/html" },
        signal: AbortSignal.timeout(10000),
      });
      await res.body?.cancel();
      const location = new URL(res.headers.get("location") ?? "");
      if (
        ![302, 303, 307].includes(res.status) ||
        location.protocol !== "https:" ||
        !location.hostname.endsWith(".cloudflareaccess.com") ||
        !location.pathname.startsWith(
          "/cdn-cgi/access/login/" + new URL(url).hostname,
        )
      )
        throw new Error();
    }
    const session = target.apiOrigin + "/api/v1/admin/session";
    const config = target.managerOrigin + "/config.json";
    phase = "verify Access redirects";
    await Promise.all([checkAccess(session), checkAccess(config)]);
    for (const w of workers) {
      phase = "verify " + w.label + " identity and alternate URLs";
      z.object({ id: z.literal(w.id) }).parse(await get("workers/" + w.name));
      z.object({
        enabled: z.literal(false),
        previews_enabled: z.literal(false),
      }).parse(await get("scripts/" + w.name + "/subdomain"));
    }
    phase = "verify API bindings and cron";
    const prefix = "scripts/" + workers[0].name;
    verifyBindings(target, await get(prefix + "/bindings"));
    z.object({
      schedules: z.tuple([z.object({ cron: z.literal("17 * * * *") })]),
    }).parse(await get(prefix + "/schedules"));
    function wrangler(w: (typeof workers)[number], args: string[]) {
      const output = join(dir, w.label + "-" + args[0] + ".jsonl");
      execFileSync(
        resolve("node_modules/.bin/wrangler"),
        ["versions", ...args, "--message", message, "--config", w.config],
        {
          cwd: dir,
          stdio: "pipe",
          timeout: 120000,
          env: {
            ...clean,
            ...credentials,
            CI: "true",
            WRANGLER_CI_MATCH_TAG: w.id,
            WRANGLER_LOG_PATH: join(dir, "logs"),
            WRANGLER_OUTPUT_FILE_PATH: output,
          },
        },
      );
      return readFileSync(output, "utf8");
    }
    for (const w of workers) {
      phase = "upload " + w.label;
      w.version = uploadedVersion(
        wrangler(w, ["upload", "--strict"]),
        w.name,
        w.id,
      );
    }
    for (const w of workers) {
      phase = "activate " + w.label + " and verify current deployment";
      console.log("Activating", w.label, w.version, message);
      wrangler(w, ["deploy", w.version + "@100%", "--yes"]);
      const latest = z
        .object({ deployments: z.array(z.unknown()) })
        .parse(await get("scripts/" + w.name + "/deployments")).deployments[0];
      z.object({
        versions: z.tuple([
          z.object({
            version_id: z.literal(w.version),
            percentage: z.literal(100),
          }),
        ]),
      }).parse(latest);
      if (w.label === "API")
        verifyBindings(target, await get(prefix + "/bindings"), true);
      await checkAccess(w.label === "API" ? session : config);
      console.log(w.label, "confirmed");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
run().catch(() => {
  console.error(
    "Staging stopped during phase — " +
      phase +
      ". Check the active versions and deployment guide before retrying.",
  );
  process.exitCode = 1;
});
