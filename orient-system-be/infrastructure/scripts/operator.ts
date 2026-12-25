import { readFile } from "node:fs/promises";
import { input, select, password, confirm } from "@inquirer/prompts";
import { getPlatformProxy } from "wrangler";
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
  stagingTarget,
  requireRemoteStaging,
} from "./staging-target.ts";
import { checkTarget, checkRemote, selection } from "./target.ts";

export async function run(action: "create" | "reset") {
  try {
    const target = selection(process.argv.slice(2));
    if (!process.stdin.isTTY || !process.stdout.isTTY)
      throw new Error("Interactive terminal required");
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token =
      target.env === "staging"
        ? process.env.ORIENT_STAGING_API_TOKEN
        : process.env.CLOUDFLARE_API_TOKEN;
    const raw: unknown = JSON.parse(await readFile(target.configPath, "utf8"));
    const binding = checkTarget(target, raw, accountId);
    if (target.env === "staging") {
      const staging = stagingTarget(target, stagingInventory(process.env), raw);
      process.env.CLOUDFLARE_API_TOKEN = requireRemoteStaging(
        staging.preview,
        Boolean(process.env.CI),
        true,
        token,
      );
    }
    if (binding.remote) {
      if (!accountId || !token)
        throw new Error("Cloudflare credentials required");
      await checkRemote(accountId, token, binding);
    }
    console.log(
      `Selected ${target.instance} / ${target.env} / DB / ${binding.database_name} / ${binding.database_id}`,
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
    const proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: target.configPath,
      remoteBindings: binding.remote,
      persist: !binding.remote,
    });
    try {
      const db = proxy.env.DB;
      const applied = await db
        .prepare("SELECT name FROM d1_migrations WHERE name=?")
        .bind("0001_access_invariants.sql")
        .first();
      if (!applied) throw new Error("Unmigrated database");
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
      "Operation not confirmed. Check the target, credentials, migrations, account and audit history before retrying.",
    );
    process.exitCode = 1;
  }
}
