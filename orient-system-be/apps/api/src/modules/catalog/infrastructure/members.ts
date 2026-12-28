import { sql } from "drizzle-orm";
import type { Assertion, WriteStep } from "../../idempotency/index.ts";
import { OperationFailure } from "../../../shared/failure.ts";
import { advance, positionStep } from "../domain/category.ts";

type Member = {
  id: string;
  version: number;
  sort_order: number;
  last_updated_at: number;
  is_enabled: number | null;
  is_available: number | null;
};

// Read at most one more than the observed count, never more than the step
// ceiling plus one. A changed count invalidates this attempt, even on a join.
export async function loadMembers(db: D1Database, id: string, count: number) {
  if (count > 10_000) throw new OperationFailure("database");
  const { results } = await db
    .prepare(
      `SELECT p.id,p.version,p.sort_order,p.last_updated_at,
    m.is_enabled,m.is_available FROM products p LEFT JOIN product_menu m ON m.product_id=p.id
    WHERE p.category_id=? AND p.deleted_at IS NULL ORDER BY p.sort_order,p.id LIMIT ?`,
    )
    .bind(id, count + 1)
    .all<Member>();
  return results.length === count ? results : null;
}

// Keep both proofs inside 496 KiB, leaving 16 KiB for the category, actor,
// audit and executor. The executor checks the actual compiled batch as well.
const encoder = new TextEncoder();
function tuples(
  rows: Member[],
  position: (member: Member) => number,
  after: boolean,
) {
  const chunks: string[] = [];
  let current = "[",
    bytes = 2;
  for (const member of rows) {
    const tuple = JSON.stringify([
      member.id,
      after ? advance(member.version) : member.version,
      position(member),
      member.is_enabled,
      member.is_available,
      ...(after ? [] : [member.last_updated_at]),
    ]);
    const size = encoder.encode(tuple).length;
    if (size + 2 > 65536) throw new OperationFailure("database");
    if (bytes + size + 1 > 65536) {
      chunks.push(current + "]");
      current = "[";
      bytes = 2;
    }
    if (bytes > 2) {
      current += ",";
      bytes++;
    }
    current += tuple;
    bytes += size;
  }
  if (bytes > 2) chunks.push(current + "]");
  return chunks;
}

export function unlinkMembers(
  id: string,
  rows: Member[],
  tail: number,
  time: number,
) {
  const before = tuples(rows, (row) => row.sort_order, false);
  let end = tail;
  const after = tuples(
    rows,
    (row) => {
      if (!row.is_enabled) return row.sort_order;
      end = advance(end, positionStep);
      return end;
    },
    true,
  );
  const bytes = [...before, ...after].reduce(
    (total, text) => total + encoder.encode(text).length,
    0,
  );
  if (bytes > 496 * 1024) throw new OperationFailure("database");

  // One indexed lookup per tuple. The separate active count excludes extras.
  const match = (chunk: string, moved: boolean) => sql`NOT EXISTS(
    SELECT 1 FROM json_each(${chunk}) item WHERE NOT EXISTS(
      SELECT 1 FROM products p LEFT JOIN product_menu m ON m.product_id=p.id
      WHERE p.id=(item.value ->> 0) AND p.deleted_at IS NULL
        AND p.category_id IS ${moved ? null : id}
        AND p.version=(item.value ->> 1) AND p.sort_order=(item.value ->> 2)
        AND m.is_enabled IS (item.value ->> 3) AND m.is_available IS (item.value ->> 4)
        AND p.last_updated_at=${moved ? time : sql`(item.value ->> 5)`}))`;
  const guards = before.map((chunk): Assertion => ({
    condition: match(chunk, false),
    reason: "MEMBERSHIP_CHANGED",
  }));

  // The window sees the original indexed group. Only enabled rows take a
  // rank, including unavailable or out-of-stock members. No write per chunk.
  const write: WriteStep = {
    expectedChanges: rows.length,
    statement: sql`UPDATE products SET category_id=NULL, version=version+1,
        last_updated_at=${time}, sort_order=moved.position
      FROM (SELECT p.id AS member_id, CASE WHEN m.is_enabled=1 THEN
          ${tail} + ${positionStep} * sum(coalesce(m.is_enabled,0)) OVER (
            ORDER BY p.sort_order,p.id ROWS UNBOUNDED PRECEDING)
          ELSE p.sort_order END AS position
        FROM products p LEFT JOIN product_menu m ON m.product_id=p.id
        WHERE p.category_id=${id} AND p.deleted_at IS NULL) AS moved
      WHERE products.id=moved.member_id AND category_id=${id} AND deleted_at IS NULL
        AND version<${Number.MAX_SAFE_INTEGER} AND last_updated_at<=${time}`,
  };
  return { guards, write, results: after.map((chunk) => match(chunk, true)) };
}
