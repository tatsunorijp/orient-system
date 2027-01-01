import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { databaseTime, prepareWriteBatch } from "../../idempotency/index.ts";
import { OperationFailure } from "../../../shared/failure.ts";
import type { ImageStorage } from "../application/media.ts";
import { retiredImage } from "./media-reads.ts";

const now = sql.raw(databaseTime);
const hour = 3_600_000;
const day = 24 * hour;
const retryAfter = hour;
const verifyAfterRemoval = day;
const absenceIntervals = [day, 3 * day, 7 * day, 30 * day, 90 * day] as const;
const pageSize = 16;
const verificationSlots = 4;
const pendingLimit = 24 * pageSize;

type Claim = {
  object_key: string;
  due_at: number;
  previous: number | null;
};

// Sample at most one day's capacity plus a lookahead, in the claim transaction.
const backlog = sql`SELECT count(*) AS pending,coalesce(${now}-min(due_at),0) AS age
  FROM (SELECT due_at FROM media_intents WHERE due_at<=${now}
    ORDER BY due_at,object_key LIMIT ${pendingLimit + 1})`;

// Read the previous streak from the materialized page. Reset it on claim so
// even a crash after discovering late bytes leaves an urgent, short retry.
// Each class can borrow unused slots. Only the bounded candidates are sorted.
const claim = sql`WITH urgent AS MATERIALIZED (
    SELECT object_key,due_at FROM media_intents INDEXED BY media_cleanup_due
    WHERE (state='pending' OR absence_checks IS NULL) AND due_at<=${now}
    ORDER BY due_at,object_key LIMIT ${pageSize}
  ), checks AS MATERIALIZED (
    SELECT object_key,absence_checks FROM media_intents INDEXED BY media_verification_due
    WHERE state='retired' AND absence_checks IS NOT NULL AND due_at<=${now}
    ORDER BY due_at,object_key LIMIT max(${verificationSlots},${pageSize}-(SELECT count(*) FROM urgent))
  ), page AS MATERIALIZED (
    SELECT object_key,absence_checks FROM checks
    UNION ALL SELECT object_key,NULL FROM (
      SELECT object_key FROM urgent ORDER BY due_at,object_key LIMIT ${pageSize}-(SELECT count(*) FROM checks)
    )
  )
  UPDATE media_intents SET state='retired',absence_checks=NULL,due_at=${now}+${retryAfter}
  WHERE object_key IN (SELECT object_key FROM page)
    AND due_at<=${now} AND state IN ('retired','pending')
  RETURNING object_key,due_at,(SELECT absence_checks FROM page WHERE page.object_key=media_intents.object_key) AS previous`;

export async function maintainImages(db: D1Database, storage: ImageStorage) {
  const [sample, claimed] = await db.batch(
    prepareWriteBatch(db, [backlog, claim]),
  );
  const { pending, age } = sample.results[0] as {
    pending: number;
    age: number;
  };
  const page = claimed.results as Claim[];
  const counts = {
    pending: Math.min(pending, pendingLimit),
    pendingCapped: pending > pendingLimit,
    oldestDueAgeMs: age,
    claimed: page.length,
    processed: 0,
    removed: 0,
    absent: 0,
    storageFailures: 0,
    databaseFailures: 0,
    deferred: 0,
  };
  // SQLite does not order RETURNING. Start one periodic check alongside
  // urgent work even if a provider stall consumes the entire time budget.
  const urgent = page.filter((row) => row.previous === null);
  const checks = page.filter((row) => row.previous !== null);
  const done: { key: string; lease: number; streak: number; delay: number }[] =
    [];
  const deadline = Date.now() + 15000;
  async function attempt(key: string) {
    const image = await retiredImage(db, key);
    if (!image) throw new OperationFailure("database");
    return storage.remove(image);
  }
  async function drain(preferChecks: boolean) {
    while (Date.now() < deadline) {
      const row = preferChecks
        ? (checks.pop() ?? urgent.pop())
        : (urgent.pop() ?? checks.pop());
      if (!row) return;
      counts.processed++;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const expired = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new OperationFailure("storage")),
            deadline - Date.now(),
          );
        });
        const removed = await Promise.race([attempt(row.object_key), expired]);
        if (removed) counts.removed++;
        else counts.absent++;
        const streak = removed
          ? 0
          : Math.min((row.previous ?? 0) + 1, absenceIntervals.length);
        done.push({
          key: row.object_key,
          lease: row.due_at,
          streak,
          delay: removed ? verifyAfterRemoval : absenceIntervals[streak - 1],
        });
      } catch (error) {
        if (error instanceof OperationFailure && error.category === "storage")
          counts.storageFailures++;
        else counts.databaseFailures++;
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, (_, i) => drain(i === 0)));
  counts.deferred = page.length - counts.processed;
  if (done.length) {
    // An old invocation cannot reschedule a newer claim. One bounded update
    // persists only acknowledged results, leaving the retry intact on failure.
    try {
      const result = await drizzle(db).run(sql`UPDATE media_intents
        SET due_at=${now}+json_extract(value,'$.delay'),absence_checks=json_extract(value,'$.streak')
        FROM json_each(${JSON.stringify(done)})
        WHERE object_key=json_extract(value,'$.key') AND due_at=json_extract(value,'$.lease')
          AND state='retired' AND absence_checks IS NULL`);
      counts.databaseFailures += done.length - result.meta.changes;
    } catch {
      counts.databaseFailures += done.length;
    }
  }
  return counts;
}
