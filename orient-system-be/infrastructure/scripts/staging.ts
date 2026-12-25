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
import { selection, checkRemote } from "./target.ts";
import {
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
  console.log(
    target.instance,
    "/ staging /",
    db.database_name,
    apiOrigin,
    managerOrigin,
  );
  if (action === "validate") return;

  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    WRANGLER_SEND_METRICS: "false",
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
  };
  const remote = action !== "dry-run";
  if (remote) {
    const token = requireRemoteStaging(
      preview,
      Boolean(process.env.CI),
      Boolean(process.stdin.isTTY && process.stdout.isTTY),
      process.env.ORIENT_STAGING_API_TOKEN,
    );
    if (process.env.CLOUDFLARE_ACCOUNT_ID !== account)
      throw new Error("Account mismatch");
    await checkRemote(account, token, db);
    if (
      (await input({
        message: "Type the staging database UUID to authorize " + action,
      })) !== db.database_id
    )
      throw new Error("Incorrect target");
  }

  mkdirSync(".wrangler", { recursive: true });
  const dir = mkdtempSync(resolve(".wrangler/staging-"));
  try {
    env.WRANGLER_LOG_PATH = join(dir, "logs");
    const api = join(dir, "api.json");
    writeFileSync(api, JSON.stringify(staging.config));
    const wrangler = resolve("node_modules/.bin/wrangler");
    const options = {
      cwd: dir,
      env: remote
        ? {
            ...env,
            CLOUDFLARE_ACCOUNT_ID: account,
            CLOUDFLARE_API_TOKEN: process.env.ORIENT_STAGING_API_TOKEN,
          }
        : env,
    };
    function execute(args: string[], config = api) {
      execFileSync(wrangler, [...args, "--config", config], {
        ...options,
        stdio: "inherit",
      });
    }
    switch (action) {
      case "inspect":
        execute(["d1", "migrations", "list", "DB", "--remote"]);
        execute(["d1", "time-travel", "info", "DB"]);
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
    "Staging operation not confirmed. Check selection, inventory, manifest, account, D1 and command output before retrying.",
  );
  process.exitCode = 1;
});
