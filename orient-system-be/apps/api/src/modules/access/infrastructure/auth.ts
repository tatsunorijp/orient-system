import { betterAuth } from "better-auth/minimal";
import { createAuthEndpoint, isAPIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { verifyPassword } from "better-auth/crypto";
import { drizzle } from "drizzle-orm/d1";
import { and, eq } from "drizzle-orm";
import * as schema from "../../../../../../packages/database/schema.ts";
import {
  minPasswordLength,
  maxPasswordLength,
} from "../../../../../../packages/contracts/access.ts";
import { lifetimeSeconds, maxFailures, AccessError } from "../domain/policy.ts";
import type { Bindings } from "../../../env.ts";

export const passwordOptions = {
  enabled: true,
  minPasswordLength,
  maxPasswordLength,
  disableSignUp: true,
};

// A pathless Better Auth endpoint verifies the signed cookie before any D1 lookup.
// getSession would delete an expired row before we could classify it.
const signedSession = createAuthEndpoint(
  { method: "GET", requireHeaders: true },
  async (ctx) =>
    ctx.getSignedCookie(
      ctx.context.authCookies.sessionToken.name,
      ctx.context.secret,
    ),
);

type Attempt = { subject: string; version: number; requestId?: string };
export function authFor(
  env: Pick<
    Bindings,
    "DB" | "API_ORIGIN" | "MANAGER_ORIGIN" | "BETTER_AUTH_SECRET"
  >,
  attempt?: Attempt,
) {
  const db = drizzle(env.DB);
  return betterAuth({
    baseURL: env.API_ORIGIN,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.MANAGER_ORIGIN],
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema,
      transaction: false,
    }),
    logger: { disabled: true },
    telemetry: { enabled: false },
    rateLimit: { enabled: false }, // D1 limits the source before invoking signInEmail.
    emailAndPassword: {
      ...passwordOptions,
      password: {
        verify: async (input) => {
          const valid = await verifyPassword(input);
          if (!valid && attempt) await recordFailure(env.DB, attempt);
          return valid;
        },
      },
    },
    advanced: { useSecureCookies: true, database: { generateId: "uuid" } },
    session: {
      expiresIn: lifetimeSeconds,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
      additionalFields: {
        accessVersion: {
          type: "number",
          input: false,
          returned: false,
          required: false,
        },
      },
    },
    plugins: [{ id: "signed-session", endpoints: { signedSession } }],
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            if (!attempt || session.userId !== attempt.subject) return false;
            return {
              data: {
                ...session,
                accessVersion: attempt.version,
                expiresAt: new Date(
                  session.createdAt.getTime() + lifetimeSeconds * 1000,
                ),
              },
            };
          },
        },
      },
    },
  });
}

export async function recordFailure(db: D1Database, attempt: Attempt) {
  const result = await db
    .prepare(
      `UPDATE staff_users SET
    failed_login_attempts=failed_login_attempts+1,
    locked_at=CASE WHEN failed_login_attempts+1=?1 THEN ?2 ELSE NULL END,
    is_active=failed_login_attempts+1 < ?1, updated_at=?2
    WHERE auth_subject=?3 AND access_version=?4 AND is_active=1
    RETURNING is_active`,
    )
    .bind(maxFailures, Date.now(), attempt.subject, attempt.version)
    .first<{ is_active: number }>();
  if (result?.is_active === 0)
    console.warn({
      action: "account.locked",
      status: "locked",
      requestId: attempt.requestId,
    });
}

export async function limitLogin(db: D1Database, ip: string) {
  const window = Math.floor(Date.now() / 60000);
  const row = await db
    .prepare(
      `INSERT INTO login_limits(source,window,attempts) VALUES (?, ?, 1)
   ON CONFLICT(source) DO UPDATE SET window=excluded.window,
   attempts=CASE WHEN window=excluded.window THEN attempts+1 ELSE 1 END
   RETURNING attempts`,
    )
    .bind(ip, window)
    .first<{ attempts: number }>();
  if (!row) throw new AccessError("SERVICE_UNAVAILABLE");
  if (row.attempts > 20) throw new AccessError("RATE_LIMITED");
}

export async function signIn(
  env: Bindings,
  body: { email: string; password: string },
  requestId: string,
) {
  const { staff, user } = schema;
  const [attempt] = await drizzle(env.DB)
    .select({ subject: staff.authSubject, version: staff.accessVersion })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.authSubject))
    .where(and(eq(user.email, body.email), eq(staff.isActive, true)));
  const auth = authFor(env, attempt ? { ...attempt, requestId } : undefined);
  try {
    const { headers, response } = await auth.api.signInEmail({
      body,
      headers: new Headers({ origin: env.MANAGER_ORIGIN }),
      returnHeaders: true,
    });
    // Only the host-only cookie leaves this boundary. Better Auth also returns a raw token and subject.
    return Response.json({ redirect: response.redirect }, { headers });
  } catch (error) {
    if (isAPIError(error) && error.statusCode === 401)
      return Response.json(
        {
          code: "INVALID_EMAIL_OR_PASSWORD",
          message: "Invalid email or password",
        },
        { status: 401 },
      );
    throw error;
  }
}

export async function signOut(
  env: Bindings,
  headers: Headers,
  sessionId: string,
) {
  const result = await authFor(env).api.signOut({ headers, asResponse: true });
  // Native logout handles adapter errors internally. Confirm deletion before clearing the cookie.
  const [remaining] = await drizzle(env.DB)
    .select({ id: schema.session.id })
    .from(schema.session)
    .where(eq(schema.session.id, sessionId));
  if (!result.ok || remaining) throw new AccessError("SERVICE_UNAVAILABLE");
  return result;
}

export async function cleanup(db: D1Database, now: number) {
  await db.batch([
    db
      .prepare("DELETE FROM auth_sessions WHERE expires_at <= ?")
      .bind(now - 3600000),
    db
      .prepare("DELETE FROM login_limits WHERE window < ?")
      .bind(Math.floor(now / 60000)),
  ]);
}
