import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  staff,
  session,
  user,
} from "../../../../../../packages/database/schema.ts";
import { userDTO } from "../../../../../../packages/contracts/access.ts";
import {
  AccessError,
  administrators,
  requireActive,
} from "../domain/policy.ts";
import type { Profiles } from "../application/edit.ts";
import type { Bindings } from "../../../env.ts";
import { authFor } from "./auth.ts";

function project(row: typeof staff.$inferSelect, email: string) {
  return userDTO.parse({
    id: row.id,
    name: row.name,
    email,
    role: row.role,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

export async function authenticate(env: Bindings, headers: Headers) {
  const token = await authFor(env).api.signedSession({ headers });
  if (!token) throw new AccessError("UNAUTHENTICATED");
  const [row] = await drizzle(env.DB)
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
  return requireActive(
    row
      ? {
          user: project(row.staff, row.email),
          sessionId: row.sessionId,
          expiresAt: row.expiresAt.getTime(),
        }
      : null,
    Date.now(),
  );
}

export function profiles(db: D1Database): Profiles {
  return {
    async update(actor, target, patch, administrative, requestId) {
      const now = Date.now();
      // Recheck the session and current role inside the write. A concurrent demotion,
      // reset or logout between middleware and this batch must prevent the edit.
      const update = db
        .prepare(
          `UPDATE staff_users SET name=coalesce(?1,name), role=coalesce(?2,role),
    is_active=coalesce(?3,is_active),updated_at=?4 WHERE id=?5 AND EXISTS (
      SELECT 1 FROM staff_users a JOIN auth_sessions s ON s.user_id=a.auth_subject
      WHERE a.id=?6 AND s.id=?7 AND a.is_active=1 AND s.access_version=a.access_version
      AND s.expires_at>?4 AND (?8=0 OR a.role IN (?9,?10))
    ) RETURNING id`,
        )
        .bind(
          patch.name ?? null,
          patch.role ?? null,
          patch.isActive === undefined ? null : Number(patch.isActive),
          now,
          target,
          actor.user.id,
          actor.sessionId,
          Number(administrative),
          ...administrators,
        );
      const audit = db
        .prepare(
          `INSERT INTO audit_logs(id,actor_user_id,action,resource_id,request_id,created_at)
   SELECT ?,?,?,?,?,? WHERE changes()=1`,
        )
        .bind(
          crypto.randomUUID(),
          actor.user.id,
          patch.isActive === false
            ? "account.deactivated"
            : patch.isActive
              ? "account.activated"
              : "profile.edited",
          target,
          requestId,
          now,
        );
      const read = db
        .prepare(
          `SELECT s.id,s.name,u.email,s.role,s.is_active,s.last_login_at,s.created_at,s.updated_at
   FROM staff_users s JOIN auth_users u ON u.id=s.auth_subject WHERE s.id=?`,
        )
        .bind(target);
      try {
        const [write, log, result] = await db.batch<Record<string, unknown>>([
          update,
          audit,
          read,
        ]);
        const row = result.results[0];
        if (!row) throw new AccessError("NOT_FOUND");
        if (!write.results.length) throw new AccessError("FORBIDDEN");
        if (log.meta.changes !== 1)
          throw new AccessError("SERVICE_UNAVAILABLE");
        return userDTO.parse({
          id: row.id,
          name: row.name,
          email: row.email,
          role: row.role,
          isActive: !!row.is_active,
          lastLoginAt:
            row.last_login_at === null
              ? null
              : new Date(Number(row.last_login_at)).toISOString(),
          createdAt: new Date(Number(row.created_at)).toISOString(),
          updatedAt: new Date(Number(row.updated_at)).toISOString(),
        });
      } catch (error) {
        if (error instanceof Error) {
          if (error.message.includes("LAST_OWNER"))
            throw new AccessError("LAST_OWNER");
          if (error.message.includes("ACCOUNT_LOCKED"))
            throw new AccessError("ACCOUNT_LOCKED");
        }
        throw error;
      }
    },
  };
}
