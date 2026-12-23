import { betterAuth } from "better-auth/minimal";
import { memoryAdapter } from "better-auth/adapters/memory";
import { drizzle } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import { account, audit, staff, user } from "../../packages/database/schema.ts";
import { createInput, resetInput } from "../../packages/contracts/access.ts";
import {
  authFor,
  passwordOptions,
} from "../../apps/api/src/modules/access/infrastructure/auth.ts";

// These server-only calls never issue cookies or need the deployed Worker's signing key.
const operatorOptions = () => ({
  secret: crypto.randomUUID() + crypto.randomUUID(),
  baseURL: "https://operator.invalid",
});

export async function createAccount(binding: D1Database, input: unknown) {
  const { name, email, password, role } = createInput.parse(input);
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
  const id = crypto.randomUUID(),
    now = new Date();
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
      requestId: crypto.randomUUID(),
      action: "account.created",
      createdAt: now,
    }),
  ]);
  if (
    created?.id !== id ||
    !created.isActive ||
    created.role !== role ||
    created.failedLoginAttempts !== 0 ||
    created.lockedAt !== null ||
    created.lastLoginAt !== null
  )
    throw new Error("Provisioning verification failed");
  return id;
}

export async function resetPassword(binding: D1Database, input: unknown) {
  const { email, password } = resetInput.parse(input);
  const db = drizzle(binding);
  const find = () =>
    db
      .select({ profile: staff })
      .from(staff)
      .innerJoin(user, eq(user.id, staff.authSubject))
      .where(eq(user.email, email))
      .get();
  const before = await find();
  if (!before) throw new Error("Missing profile");
  const { baseURL, secret } = operatorOptions();
  const ctx = await authFor({
    DB: binding,
    BETTER_AUTH_SECRET: secret,
    API_ORIGIN: baseURL,
    MANAGER_ORIGIN: baseURL,
  }).$context;
  const subject = before.profile.authSubject;
  await ctx.internalAdapter.updatePassword(
    subject,
    await ctx.password.hash(password),
  );
  const after = (await find())?.profile;
  const sessions = await binding
    .prepare("SELECT count(*) AS n FROM auth_sessions WHERE user_id=?")
    .bind(subject)
    .first<number>("n");
  const [credential] = await ctx.internalAdapter.findAccounts(subject);
  if (
    !after ||
    after.accessVersion !== before.profile.accessVersion + 1 ||
    after.failedLoginAttempts !== 0 ||
    after.lockedAt !== null ||
    after.isActive !==
      (before.profile.isActive || before.profile.lockedAt !== null) ||
    sessions !== 0 ||
    !credential?.password ||
    !(await ctx.password.verify({ hash: credential.password, password }))
  )
    throw new Error("Recovery verification failed");
  return after.id;
}
