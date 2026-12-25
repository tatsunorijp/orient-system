import { OperationFailure } from "../../../shared/failure.ts";
import { AccessError, administrators, type Profile } from "../domain/policy.ts";
import type { Profiles } from "../application/edit.ts";

type ProfileRow = Pick<Profile, "id" | "name" | "email" | "role"> & {
  is_active: number;
  created_at: number;
  updated_at: number;
  last_login_at: number | null;
};

export function profiles(db: D1Database): Profiles {
  return {
    async update(actor, target, patch, administrative, requestId) {
      try {
        const now = Date.now();
        // Recheck the session and current role inside the write. A concurrent demotion,
        // reset or logout between middleware and this batch must prevent the edit.
        // A queued write must also be valid at D1 execution time.
        const update = db
          .prepare(
            `UPDATE staff_users SET name=coalesce(?1,name), role=coalesce(?2,role),
    is_active=coalesce(?3,is_active),updated_at=?4 WHERE id=?5 AND EXISTS (
      SELECT 1 FROM staff_users a JOIN auth_sessions s ON s.user_id=a.auth_subject
      WHERE a.id=?6 AND s.id=?7 AND a.is_active=1 AND s.access_version=a.access_version
      AND s.expires_at > max(?4, unixepoch('subsec') * 1000)
      AND (?8=0 OR a.role IN (?9,?10))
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
        const [write, log, result] = await db.batch<ProfileRow>([
          update,
          audit,
          read,
        ]);
        const row = result.results[0];
        if (!row) throw new AccessError("NOT_FOUND");
        if (!write.results.length) throw new AccessError("FORBIDDEN");
        if (log.meta.changes !== 1) throw new Error("Missing edit audit");
        return {
          id: row.id,
          name: row.name,
          email: row.email,
          role: row.role,
          isActive: !!row.is_active,
          lastLoginAt:
            row.last_login_at === null ? null : new Date(row.last_login_at),
          createdAt: new Date(row.created_at),
          updatedAt: new Date(row.updated_at),
        };
      } catch (error) {
        if (error instanceof AccessError) throw error;
        if (error instanceof Error) {
          if (error.message.includes("LAST_OWNER"))
            throw new AccessError("LAST_OWNER");
          if (error.message.includes("ACCOUNT_LOCKED"))
            throw new AccessError("ACCOUNT_LOCKED");
        }
        throw new OperationFailure("database");
      }
    },
  };
}
