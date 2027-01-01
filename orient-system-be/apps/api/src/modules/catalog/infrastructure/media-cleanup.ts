import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { databaseTime } from "../../idempotency/index.ts";
import { OperationFailure } from "../../../shared/failure.ts";
import type { ImageStorage } from "../application/media.ts";
import { retiredImage } from "./media-reads.ts";

const now = sql.raw(databaseTime);
const hour = 3600000;
const pageSize = 16;

// Claim before I/O. A failing or interrupted page moves behind the backlog.
// Every generation remains discoverable even after confirmed physical removal.
export async function maintainImages(db: D1Database, storage: ImageStorage) {
  const store = drizzle(db);
  const page = await store.all<{
    object_key: string;
  }>(sql`UPDATE media_intents SET state='retired',due_at=${now}+${hour}
    WHERE object_key IN (SELECT object_key FROM media_intents
      WHERE due_at<=${now} ORDER BY due_at,object_key LIMIT ${pageSize})
    AND due_at<=${now} AND state IN ('retired','pending') RETURNING object_key`);
  const done: string[] = [];
  const counts = {
    claimed: page.length,
    removed: 0,
    storageFailures: 0,
    databaseFailures: 0,
    deferred: 0,
  };
  const deadline = Date.now() + 15000;
  async function attempt(key: string) {
    const image = await retiredImage(db, key);
    if (!image) throw new OperationFailure("database");
    return storage.remove(image);
  }
  async function drain() {
    while (page.length && Date.now() < deadline) {
      const { object_key: key } = page.pop()!;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const expired = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new OperationFailure("storage")),
            deadline - Date.now(),
          );
        });
        if (await Promise.race([attempt(key), expired])) counts.removed++;
        done.push(key);
      } catch (error) {
        if (error instanceof OperationFailure && error.category === "storage")
          counts.storageFailures++;
        else counts.databaseFailures++;
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, drain));
  counts.deferred = page.length;
  if (done.length)
    await store.run(sql`UPDATE media_intents SET due_at=${now}+${24 * hour}
    WHERE state='retired' AND object_key IN ${done}`);
  return counts;
}
