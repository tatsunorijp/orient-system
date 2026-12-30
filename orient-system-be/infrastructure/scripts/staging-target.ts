import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { checkTarget, remoteCredentials, type selection } from "./target.ts";

type Target = ReturnType<typeof selection>;
const template = readFileSync(
  new URL("../cloudflare/staging.example.json", import.meta.url),
  "utf8",
);
const inventory = z.object({
  account: z.string().regex(/^[a-f0-9]{32}$/),
  database: z.uuidv4(),
  zone: z
    .hostname()
    .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)
    .max(237),
});

export const example = {
  account: "0".repeat(32),
  database: "22222222-2222-4222-8222-222222222222",
  zone: "example.invalid",
};

export function stagingInventory(env: NodeJS.ProcessEnv) {
  return inventory.parse({
    account: env.ORIENT_STAGING_ACCOUNT_ID,
    database: env.ORIENT_STAGING_DATABASE_ID,
    zone: env.ORIENT_STAGING_ZONE,
  });
}

export function stagingTarget(
  target: Target,
  pins: z.infer<typeof inventory>,
  raw?: unknown,
) {
  const { instance, env } = target;
  const { account, database, zone } = inventory.parse(pins);
  const preview = instance === "example";
  if (
    env !== "staging" ||
    instance === "demo" ||
    instance.length > 40 ||
    (preview
      ? !isDeepStrictEqual(pins, example) || raw !== undefined
      : account === example.account ||
        database === example.database ||
        database === "11111111-1111-4111-8111-111111111111" ||
        /\.(invalid|test|localhost|example)$/.test(zone) ||
        raw === undefined)
  )
    throw new Error("Select a dedicated staging target");

  function render(text: string) {
    return text
      .replaceAll("<instance>", instance)
      .replaceAll("<account-id>", account)
      .replaceAll("<database-id>", database)
      .replaceAll("<zone>", zone);
  }
  const config: unknown = JSON.parse(render(template));
  // Reject extra routes, hooks, bindings, secrets and arbitrary Wrangler overrides.
  if (!preview && !isDeepStrictEqual(raw, config))
    throw new Error("Staging manifest mismatch");
  const db = checkTarget(target, config, account);
  return {
    config,
    db,
    render,
    preview,
    account,
    managerOrigin: render("https://manager-staging.<zone>"),
    apiOrigin: render("https://api-staging.<zone>"),
  };
}

export function requireRemoteStaging(
  preview: boolean,
  ci: boolean,
  terminal: boolean,
  env: NodeJS.ProcessEnv,
) {
  if (preview || ci || !terminal) throw new Error("Remote operation denied");
  return remoteCredentials("staging", env);
}
