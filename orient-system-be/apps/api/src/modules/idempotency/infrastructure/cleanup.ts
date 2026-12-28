import { expiryPredicate as expired } from "./expiry.ts";

const batchSize = 500;
const maxBatches = 5;

export const cleanupStatement = `DELETE FROM idempotency_records
    WHERE rowid IN (SELECT rowid FROM idempotency_records WHERE ${expired}
      ORDER BY expires_at, rowid LIMIT ?) AND ${expired}`;

export async function cleanupIdempotency(db: D1Database) {
  const remove = db.prepare(cleanupStatement).bind(batchSize);
  let count = 0;
  for (let i = 0; i < maxBatches; i++) {
    const { meta } = await remove.run();
    count += meta.changes;
    if (meta.changes < batchSize) break;
  }
  return count;
}
