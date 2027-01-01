import { AssertionError } from "node:assert";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { input } from "@inquirer/prompts";
import { z } from "zod";
import { selection, checkRemote, wranglerEnvironment } from "./target.ts";
import {
  checkBucket,
  example,
  requireRemoteStaging,
  stagingInventory,
  stagingTarget,
} from "./staging-target.ts";
import { buildManager, verifyManager } from "./staging-assets.ts";

async function run() {
  const action = z
    .enum([
      "validate",
      "dry-run",
      "inspect",
      "migrate",
      "secret",
      "deploy-api",
      "deploy-manager",
    ])
    .parse(process.argv[2]);
  const target = selection(process.argv.slice(3));
  if (target.env !== "staging") throw new Error("Select staging");
  const preview = target.instance === "example";
  const staging = stagingTarget(
    target,
    preview ? example : stagingInventory(process.env),
    preview ? undefined : JSON.parse(readFileSync(target.configPath, "utf8")),
  );
  const { db, account, apiOrigin, managerOrigin } = staging;
  const remote = action !== "dry-run" && action !== "validate";
  const credentials = remote
    ? requireRemoteStaging(
        preview,
        Boolean(process.env.CI),
        Boolean(process.stdin.isTTY && process.stdout.isTTY),
        process.env,
      )
    : undefined;
  if (credentials) {
    if (credentials.CLOUDFLARE_ACCOUNT_ID !== account)
      throw new Error("Account mismatch");
    await checkRemote(account, credentials.CLOUDFLARE_API_TOKEN, db);
    await checkBucket(staging, credentials.CLOUDFLARE_API_TOKEN);
  }
  console.log(
    target.instance,
    "/ staging /",
    remote ? "verified account ID" : "inventory account ID",
    account,
    "/",
    db.database_name,
    staging.media.bucket,
    apiOrigin,
    managerOrigin,
  );
  if (action === "validate") return;

  if (remote) {
    if (
      (await input({
        message: "Type the staging database UUID to authorize " + action,
      })) !== db.database_id
    )
      throw new Error("Incorrect target");
    if (
      (await input({
        message: "Type the independently verified private staging bucket name",
      })) !== staging.media.bucket
    )
      throw new Error("Incorrect bucket");
  }

  mkdirSync(".wrangler", { recursive: true });
  const dir = mkdtempSync(resolve(".wrangler/staging-"));
  try {
    const env = wranglerEnvironment(process.env);
    env.WRANGLER_LOG_PATH = join(dir, "logs");
    const api = join(dir, "api.json");
    writeFileSync(api, JSON.stringify(staging.config));
    const wrangler = resolve("node_modules/.bin/wrangler");
    const options = {
      cwd: dir,
      env: { ...env, ...credentials },
    };
    function execute(args: string[], config = api) {
      execFileSync(wrangler, [...args, "--config", config], {
        ...options,
        stdio: "inherit",
      });
    }
    switch (action) {
      case "inspect":
        // Even listing migrations can create the ledger on a fresh database.
        execute(["d1", "time-travel", "info", "DB"]);
        execute(["d1", "migrations", "list", "DB", "--remote"]);
        break;
      case "migrate":
        execute(["d1", "time-travel", "info", "DB"]);
        execute(["d1", "migrations", "apply", "DB", "--remote"]);
        break;
      case "secret":
        execute(["secret", "put", "BETTER_AUTH_SECRET"]);
        break;
      case "deploy-api": {
        const secrets = execFileSync(
          wrangler,
          ["secret", "list", "--format", "json", "--config", api],
          { ...options, encoding: "utf8" },
        );
        if (
          !z
            .array(z.object({ name: z.string() }))
            .parse(JSON.parse(secrets))
            .some((s) => s.name === "BETTER_AUTH_SECRET")
        )
          throw new Error("Missing staging secret");
        execute(["deploy", "--strict"]);
        break;
      }
      case "dry-run":
      case "deploy-manager": {
        if (!remote) execute(["deploy", "--dry-run"]);
        const manager = buildManager(dir, staging, env);
        await verifyManager(manager, staging);
        execute(["deploy", remote ? "--strict" : "--dry-run"], manager);
        break;
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

run().catch((error: unknown) => {
  if (error instanceof AssertionError)
    console.error("Static Assets verification failed", error.operator);
  console.error(
    "Staging operation not confirmed. Check selection, inventory, manifest, account, conflicting Cloudflare settings, D1, private R2 and command output before retrying.",
  );
  process.exitCode = 1;
});
