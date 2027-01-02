import { readdirSync } from "node:fs";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { z } from "zod";
import { currencies } from "../../packages/catalog/values.ts";

const options = z.strictObject({
  instance: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  env: z.enum(["local", "staging", "production"]),
});

export function selection(args: string[]) {
  const { values } = parseArgs({
    args,
    options: { instance: { type: "string" }, env: { type: "string" } },
    strict: true,
  });
  const { instance, env } = options.parse(values);
  const configPath =
    instance === "demo" && env === "local"
      ? "wrangler.json"
      : `infrastructure/cloudflare/${instance}.${env}.private.json`;
  return { instance, env, configPath };
}

export function checkTarget(
  target: ReturnType<typeof selection>,
  raw: unknown,
  accountId?: string,
) {
  const remote = target.env !== "local";
  const config = z
    .object({
      vars: z.object({
        INSTANCE: z.literal(target.instance),
        CURRENCY: z.enum(currencies),
        ENVIRONMENT: z.literal(target.env),
      }),
      account_id: z
        .string()
        .regex(/^[a-f0-9]{32}$/)
        .optional(),
      d1_databases: z.tuple([
        z.object({
          binding: z.literal("DB"),
          database_id: z.uuid(),
          database_name: z.string().min(1),
          remote: z.boolean().default(false),
          preview_database_id: z.never().optional(),
        }),
      ]),
    })
    .parse(raw);
  if (!remote)
    z.object({
      r2_buckets: z.tuple([
        z.strictObject({
          binding: z.literal("MEDIA"),
          bucket_name: z.literal(`orient-${target.instance}-local-media`),
        }),
      ]),
    }).parse(raw);
  const [db] = config.d1_databases;
  if (
    remote !== db.remote ||
    (remote && (!accountId || config.account_id !== accountId))
  )
    throw new Error("Target mismatch");
  return db;
}

export function wranglerEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    PATH: env.PATH,
    HOME: env.HOME,
    TMPDIR: env.TMPDIR,
    WRANGLER_SEND_METRICS: "false",
    CLOUDFLARE_CF_FETCH_ENABLED: "false",
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
  };
}

export function remoteCredentials(
  environment: "staging" | "production",
  env: NodeJS.ProcessEnv,
) {
  const staging = environment === "staging";
  // Wrangler accepts legacy aliases and gives global keys priority over tokens.
  for (const name of Object.keys(env)) {
    if (name === "CLOUDFLARE_ACCOUNT_ID" || name === "WRANGLER_SEND_METRICS")
      continue;
    if (!staging && name === "CLOUDFLARE_API_TOKEN") continue;
    if (
      /^(CF_|CLOUDFLARE_|WRANGLER_)/i.test(name) ||
      (!staging && name.startsWith("ORIENT_STAGING_"))
    )
      throw new Error("Conflicting Cloudflare environment");
  }
  const account = env.CLOUDFLARE_ACCOUNT_ID;
  const token = staging
    ? env.ORIENT_STAGING_API_TOKEN
    : env.CLOUDFLARE_API_TOKEN;
  if (!account || !token || /\s/.test(token))
    throw new Error("Cloudflare credentials required");
  return { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token };
}

export async function checkMigrations(db: D1Database) {
  const directory = new URL(
    "../../packages/database/migrations/",
    import.meta.url,
  );
  const required = readdirSync(directory, { withFileTypes: true })
    .filter((file) => file.isFile() && file.name.endsWith(".sql"))
    .map((file) => file.name)
    .sort();
  const { results } = await db
    .prepare("SELECT name FROM d1_migrations ORDER BY id")
    .all<{ name: string }>();
  if (
    !required.length ||
    !isDeepStrictEqual(
      results.map(({ name }) => name),
      required,
    )
  )
    throw new Error("Migration history mismatch");
}

export async function checkRemote(
  accountId: string,
  token: string,
  db: ReturnType<typeof checkTarget>,
) {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${db.database_id}`,
    {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
    },
  );
  if (!res.ok) throw new Error("Cannot verify remote database");
  z.object({
    success: z.literal(true),
    result: z.object({
      uuid: z.literal(db.database_id),
      name: z.literal(db.database_name),
    }),
  }).parse(await res.json());
}
