import { drizzle } from "drizzle-orm/d1";
import { and, eq } from "drizzle-orm";
import { staff, user } from "../../../../../../packages/database/schema.ts";
import { maxFailures } from "../domain/policy.ts";
import type { LoginAttempt } from "../application/access.ts";

export async function recordFailure(
  db: D1Database,
  attempt: LoginAttempt,
  instance?: string,
) {
  const now = Date.now();
  const update = db
    .prepare(
      `UPDATE staff_users SET
    failed_login_attempts=failed_login_attempts+1,
    locked_at=CASE WHEN failed_login_attempts+1=?1 THEN ?2 ELSE NULL END,
    is_active=failed_login_attempts+1 < ?1, updated_at=?2
    WHERE auth_subject=?3 AND access_version=?4 AND is_active=1
    RETURNING is_active`,
    )
    .bind(maxFailures, now, attempt.subject, attempt.version);
  // The trigger creates the audit row. Only this batch can see the just-locked
  // profile before a concurrent recovery, and stale attempts change zero rows.
  const correlate = db
    .prepare(
      `UPDATE audit_logs SET request_id=?1
    WHERE changes()=1 AND rowid=(SELECT max(rowid) FROM audit_logs)
      AND action='account.locked' AND created_at=?3 AND resource_id=(
        SELECT id FROM staff_users WHERE auth_subject=?2 AND locked_at=?3
      )`,
    )
    .bind(attempt.requestId ?? crypto.randomUUID(), attempt.subject, now);
  const [result] = await db.batch<{ is_active: number }>([update, correlate]);
  if (result.results[0]?.is_active === 0)
    console.warn({
      action: "account.locked",
      instance,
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
  if (!row) throw new Error("Missing rate limit result");
  return row.attempts <= 20;
}

export async function capture(db: D1Database, email: string) {
  const [attempt] = await drizzle(db)
    .select({ subject: staff.authSubject, version: staff.accessVersion })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.authSubject))
    .where(and(eq(user.email, email), eq(staff.isActive, true)));
  return attempt;
}

export async function cleanup(db: D1Database, now: number) {
  const results = await db.batch([
    db
      .prepare("DELETE FROM auth_sessions WHERE expires_at <= ?")
      .bind(now - 3600000),
    db
      .prepare("DELETE FROM login_limits WHERE window < ?")
      .bind(Math.floor(now / 60000)),
  ]);
  return results.reduce((count, result) => count + result.meta.changes, 0);
}
