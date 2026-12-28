import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Assertion, WriteStep } from "../../idempotency/index.ts";
import { advance } from "../domain/category.ts";

export const categoryTail = sql`SELECT id,sort_order FROM categories
  WHERE deleted_at IS NULL ORDER BY sort_order DESC,id DESC LIMIT 1`;
export const menuTail = sql`SELECT p.id,p.sort_order FROM products p
  JOIN product_menu m ON m.product_id=p.id AND m.is_enabled=1
  WHERE p.category_id IS NULL AND p.deleted_at IS NULL
  ORDER BY p.sort_order DESC,p.id DESC LIMIT 1`;

type Order = {
  revision: number;
  updated: number;
  tailId: string | null;
  tail: number;
};

// Guard both the revision and the exact last member, including tied positions.
export async function readOrder(db: D1Database, tailQuery: SQL) {
  const source = sql`FROM menu_order o LEFT JOIN (${tailQuery}) t ON true WHERE o.id=1`;
  const order = await drizzle(db)
    .get<Order>(sql`SELECT o.order_version AS revision,
    o.last_updated_at AS updated, t.id AS tailId, coalesce(t.sort_order,0) AS tail ${source}`);
  const { revision, updated, tailId, tail } = order;
  const next = advance(revision);
  const guard: Assertion = {
    reason: "MEMBERSHIP_CHANGED",
    condition: sql`EXISTS(SELECT 1 ${source} AND o.order_version=${revision}
      AND o.last_updated_at=${updated} AND t.id IS ${tailId} AND coalesce(t.sort_order,0)=${tail})`,
  };
  return {
    tail,
    updated,
    guard,
    bump(time: number): WriteStep {
      return {
        statement: sql`UPDATE menu_order SET order_version=${next},last_updated_at=${time}
          WHERE id=1 AND order_version=${revision} AND last_updated_at=${updated}`,
        expectedChanges: 1,
      };
    },
    result: (time: number) => sql`EXISTS(SELECT 1 FROM menu_order WHERE id=1
      AND order_version=${next} AND last_updated_at=${time})`,
  };
}
