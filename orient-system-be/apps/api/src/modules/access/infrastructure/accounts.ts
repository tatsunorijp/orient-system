import { betterAuth } from "better-auth/minimal";
import { memoryAdapter } from "better-auth/adapters/memory";
import { drizzle } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import {
  account,
  audit,
  staff,
  user,
} from "../../../../../../packages/database/schema.ts";
import type { NewAccount, Credentials } from "../application/accounts.ts";
import { authFor, passwordOptions } from "./auth.ts";

// These server-only calls never issue cookies or need the deployed Worker's signing key.
const operatorOptions = () => ({
  secret: crypto.randomUUID() + crypto.randomUUID(),
  baseURL: "https://operator.invalid",
});

export async function insertAccount(
  binding: D1Database,
  { name, email, role, password }: NewAccount,
  id: string,
  requestId: string,
) {
  // Stage the native identity and credential in isolation. Only the D1 batch persists them.
  const staged: {
    user: (typeof user.$inferInsert)[];
    account: (typeof account.$inferInsert)[];
  } = { user: [], account: [] };
  const auth = betterAuth({
    ...operatorOptions(),
    database: memoryAdapter(staged),
    logger: { disabled: true },
    telemetry: { enabled: false },
    advanced: { database: { generateId: "uuid" } },
    emailAndPassword: {
      ...passwordOptions,
      disableSignUp: false,
      autoSignIn: false,
    },
  });
  await auth.api.signUpEmail({ body: { name, email, password } });
  const [identity] = staged.user;
  const [credential] = staged.account;
  if (!identity || !credential || identity.id !== credential.userId)
    throw new Error("Invalid identity");
  const db = drizzle(binding);
  const now = new Date();
  const [, , [created]] = await db.batch([
    db.insert(user).values(identity),
    db.insert(account).values(credential),
    db
      .insert(staff)
      .values({
        id,
        authSubject: identity.id,
        name,
        role,
        createdAt: now,
        updatedAt: now,
      })
      .returning(),
    db.insert(audit).values({
      id: crypto.randomUUID(),
      resourceId: id,
      requestId,
      action: "account.created",
      createdAt: now,
    }),
  ]);

  return created;
}

// Operator only. The public reset flow requires a token and setPassword
// needs a live session without an existing credential.
export async function replaceCredential(
  binding: D1Database,
  { email, password }: Credentials,
) {
  const db = drizzle(binding);
  const find = () =>
    db
      .select({ profile: staff })
      .from(staff)
      .innerJoin(user, eq(user.id, staff.authSubject))
      .where(eq(user.email, email))
      .get();
  const before = (await find())?.profile;
  if (!before) throw new Error("Missing profile");
  const { baseURL, secret } = operatorOptions();
  const ctx = await authFor({
    DB: binding,
    BETTER_AUTH_SECRET: secret,
    API_ORIGIN: baseURL,
    MANAGER_ORIGIN: baseURL,
  }).$context;
  const subject = before.authSubject;
  await ctx.internalAdapter.updatePassword(
    subject,
    await ctx.password.hash(password),
  );
  const after = (await find())?.profile;
  const sessions = await binding
    .prepare("SELECT count(*) AS n FROM auth_sessions WHERE user_id=?")
    .bind(subject)
    .first<number>("n");
  const credential = await ctx.internalAdapter.findCredentialAccount(subject);

  const auditId = await binding
    .prepare(
      `SELECT request_id FROM audit_logs
    WHERE resource_id=? AND action='password.reset' AND created_at=?
    ORDER BY rowid DESC LIMIT 1`,
    )
    .bind(before.id, after?.updatedAt.getTime() ?? null)
    .first<string>("request_id");
  const verified =
    !!credential?.password &&
    (await ctx.password.verify({ hash: credential.password, password }));
  return { before, after, sessions, verified, auditId };
}
