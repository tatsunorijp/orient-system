import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  staff,
  session,
  user,
} from "../../../../../../packages/database/schema.ts";
import type { ActorContext } from "../domain/policy.ts";
import { OperationFailure, runOperation } from "../../../shared/failure.ts";

export function findSession(
  db: D1Database,
  token: string,
): Promise<ActorContext | null> {
  return runOperation("session_lookup", async () => {
    const row = await drizzle(db)
      .select({
        user: {
          id: staff.id,
          name: staff.name,
          email: user.email,
          role: staff.role,
          isActive: staff.isActive,
          lastLoginAt: staff.lastLoginAt,
          createdAt: staff.createdAt,
          updatedAt: staff.updatedAt,
        },
        sessionId: session.id,
        expiresAt: session.expiresAt,
      })
      .from(session)
      .innerJoin(user, eq(session.userId, user.id))
      .innerJoin(
        staff,
        and(
          eq(staff.authSubject, user.id),
          eq(staff.accessVersion, session.accessVersion),
        ),
      )
      .where(eq(session.token, token))
      .get();
    if (!row) return null;
    const expiresAt = row.expiresAt.getTime();
    if (!Number.isFinite(expiresAt))
      throw new OperationFailure("session_lookup");
    return { ...row, expiresAt };
  });
}

// Unique, provider-issued token only. A concurrent revocation is a successful no-op.
export async function discardSession(db: D1Database, token: string) {
  const store = drizzle(db);
  const exact = eq(session.token, token);
  const [, remaining] = await store.batch([
    store.delete(session).where(exact),
    store.select({ id: session.id }).from(session).where(exact),
  ]);
  if (remaining.length) throw new Error("Session discard unconfirmed");
}
