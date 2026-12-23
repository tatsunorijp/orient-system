import { parseArgs } from "node:util";
import { z } from "zod";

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
  const [db] = config.d1_databases;
  if (
    remote !== db.remote ||
    (remote && (!accountId || config.account_id !== accountId))
  )
    throw new Error("Target mismatch");
  return db;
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
