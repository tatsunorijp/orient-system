import { readFile } from "node:fs/promises";
import { input, select, password, confirm } from "@inquirer/prompts";
import {
  role,
  email,
  name,
  password as passwordSchema,
} from "../../packages/contracts/access.ts";
import {
  createAccount,
  resetPassword,
} from "../../apps/api/src/modules/access/operator.ts";
import {
  stagingInventory,
  checkBucket,
  stagingTarget,
  requireRemoteStaging,
} from "./staging-target.ts";
import {
  checkMigrations,
  checkRemote,
  checkTarget,
  remoteCredentials,
  selection,
  wranglerEnvironment,
} from "./target.ts";

export async function run(action: "create" | "reset") {
  const originalEnv = process.env;
  try {
    const target = selection(process.argv.slice(2));
    if (!process.stdin.isTTY || !process.stdout.isTTY)
      throw new Error("Interactive terminal required");
    const raw: unknown = JSON.parse(await readFile(target.configPath, "utf8"));
    const binding = checkTarget(target, raw, originalEnv.CLOUDFLARE_ACCOUNT_ID);
    const env = wranglerEnvironment(originalEnv);
    if (target.env !== "local") {
      const staging =
        target.env === "staging"
          ? stagingTarget(target, stagingInventory(originalEnv), raw)
          : null;
      const credentials = staging
        ? requireRemoteStaging(
            staging.preview,
            Boolean(originalEnv.CI),
            true,
            originalEnv,
          )
        : remoteCredentials("production", originalEnv);
      await checkRemote(
        credentials.CLOUDFLARE_ACCOUNT_ID,
        credentials.CLOUDFLARE_API_TOKEN,
        binding,
      );
      if (staging) {
        await checkBucket(staging, credentials.CLOUDFLARE_API_TOKEN);
        if (
          (await input({
            message:
              "Type the independently verified private staging bucket name",
          })) !== staging.media.bucket
        )
          throw new Error("Incorrect bucket");
      }
      Object.assign(env, credentials);
    }
    console.log(
      `Selected ${target.instance} / ${target.env} / DB / ${binding.database_name} / ${binding.database_id}`,
      binding.remote
        ? `/ verified account ID ${env.CLOUDFLARE_ACCOUNT_ID}`
        : "",
    );
    if (
      (await input({ message: "Type the expected database ID" })) !==
      binding.database_id
    )
      throw new Error("Incorrect database");
    if (
      target.env === "production" &&
      (await input({ message: "Type PRODUCTION to authorize this change" })) !==
        "PRODUCTION"
    )
      throw new Error("Cancelled");
    if (
      action === "reset" &&
      !(await confirm({
        message:
          "Have you independently verified the account holder's identity?",
        default: false,
      }))
    )
      throw new Error("Cancelled");
    const address = email.parse(await input({ message: "Account email" }));
    const profile =
      action === "create"
        ? {
            name: name.parse(await input({ message: "Display name" })),
            role: await select({
              message: "Role",
              choices: role.options.map((value) => ({ value, name: value })),
              default: "user",
            }),
          }
        : null;
    const credential = passwordSchema.parse(
      await password({
        message: "New password (6–128 characters)",
        toggleMask: false,
      }),
    );
    if (
      credential !==
      (await password({ message: "Repeat password", toggleMask: false }))
    )
      throw new Error("Mismatch");
    // The in-process proxy reads ambient settings, including at import time.
    process.env = env;
    const { getPlatformProxy } = await import("wrangler");
    const proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: target.configPath,
      remoteBindings: binding.remote,
      persist: !binding.remote,
    });
    try {
      const db = proxy.env.DB;
      await checkMigrations(db);
      const data = { email: address, password: credential };
      const requestId = crypto.randomUUID();
      const result = profile
        ? {
            id: await createAccount(db, { ...data, ...profile }, requestId),
            requestId,
          }
        : await resetPassword(db, data);
      console.log(
        `Verified ${action} for profile ${result.id}. Audit request ${result.requestId}.`,
      );
    } finally {
      await proxy.dispose();
    }
  } catch {
    // Validation and database exceptions can include sensitive input or SQL parameters.
    console.error(
      "Operation not confirmed. Check the target, credentials, conflicting Cloudflare settings, migrations, account and audit history before retrying.",
    );
    process.exitCode = 1;
  } finally {
    process.env = originalEnv;
  }
}
