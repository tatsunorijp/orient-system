import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  staff,
  session,
  user,
} from "../../../../../../packages/database/schema.ts";
import type { Profile } from "../domain/policy.ts";

function project(row: typeof staff.$inferSelect, email: string): Profile {
  return {
    id: row.id,
    name: row.name,
    email,
    role: row.role,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function findSession(db: D1Database, token: string) {
  const [row] = await drizzle(db)
    .select({
      staff,
      email: user.email,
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
    .where(eq(session.token, token));
  return row
    ? {
        user: project(row.staff, row.email),
        sessionId: row.sessionId,
        expiresAt: row.expiresAt.getTime(),
      }
    : null;
}
