import { betterAuth } from "better-auth/minimal";
import { createAuthEndpoint, isAPIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { verifyPassword } from "better-auth/crypto";
import { drizzle } from "drizzle-orm/d1";
import { recordFailure } from "./login.ts";
import { discardSession, findSession } from "./session.ts";
import { OperationFailure, runOperation } from "../../../shared/failure.ts";
import type {
  IssuedSession,
  LoginAttempt,
  Credentials,
} from "../application/access.ts";
import { eq } from "drizzle-orm";
import * as schema from "../../../../../../packages/database/schema.ts";
import {
  minPasswordLength,
  maxPasswordLength,
} from "../../../../../../packages/contracts/access.ts";
import { lifetimeSeconds } from "../domain/policy.ts";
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

export function authFor(
  env: Pick<
    Bindings,
    "DB" | "API_ORIGIN" | "MANAGER_ORIGIN" | "BETTER_AUTH_SECRET"
  > &
    Partial<Pick<Bindings, "INSTANCE">>,
  attempt?: LoginAttempt,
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
          if (!valid && attempt)
            await runOperation("database", () =>
              recordFailure(env.DB, attempt, env.INSTANCE),
            );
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

export async function findCurrent(env: Bindings, headers: Headers) {
  const token = await runOperation("auth_provider", () =>
    authFor(env).api.signedSession({ headers }),
  );
  return token ? findSession(env.DB, token) : null;
}

// Drizzle wraps the D1 trigger abort in a query error. Other failures must remain observable.
function staleLogin(error: unknown) {
  for (let i = 0; i < 5 && error instanceof Error; i++, error = error.cause) {
    if (/(?:^|D1_ERROR:\s*)STALE_LOGIN\b/.test(error.message)) return true;
  }
  return false;
}

export async function issue(
  env: Bindings,
  body: Credentials,
  attempt?: LoginAttempt,
): Promise<IssuedSession | null> {
  try {
    const auth = authFor(env, attempt);
    const { headers, response } = await auth.api.signInEmail({
      body,
      headers: new Headers({ origin: env.MANAGER_ORIGIN }),
      returnHeaders: true,
    });
    const token = response.token;
    if (typeof token !== "string" || !token)
      throw new OperationFailure("session_issuance");

    // Bind both operations to the confirmed token before any fallible
    // response processing. Never use the browser's incoming cookie here.
    return {
      async load() {
        const cookies = await runOperation("session_issuance", async () => {
          const { authCookies } = await auth.$context;
          const prefix = authCookies.sessionToken.name + "=";
          const values = headers
            .getSetCookie()
            .filter((value) => value.startsWith(prefix));
          if (
            response.redirect !== false ||
            values.length !== 1 ||
            !values[0].slice(prefix.length).split(";")[0]
          )
            throw new OperationFailure("session_issuance");
          return values;
        });
        return { actor: await findSession(env.DB, token), cookies };
      },
      discard: () => discardSession(env.DB, token),
    };
  } catch (error) {
    if ((isAPIError(error) && error.statusCode === 401) || staleLogin(error))
      return null;
    if (error instanceof OperationFailure) throw error;
    throw new OperationFailure("auth_provider");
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
  if (!result.ok || remaining || !result.headers.has("set-cookie"))
    throw new Error("Unconfirmed revocation");
  return result.headers.getSetCookie();
}
