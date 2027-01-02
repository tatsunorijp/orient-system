import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Assertion, WriteStep } from "../../idempotency/index.ts";
import { advance } from "../domain/category.ts";
import { menuHasRoom } from "./menu-membership.ts";

export const categoryTail = sql`SELECT id,sort_order FROM categories
  WHERE deleted_at IS NULL ORDER BY sort_order DESC,id DESC LIMIT 1`;
export function productTail(
  categoryId: string | null,
  enabled: boolean,
  except?: string,
) {
  return sql`SELECT p.id,p.sort_order FROM products p
  ${enabled ? sql`JOIN product_menu m ON m.product_id=p.id AND m.is_enabled=1` : sql.empty()}
  WHERE p.category_id IS ${categoryId} AND p.deleted_at IS NULL
  ${except ? sql`AND p.id<>${except}` : sql.empty()}
  ORDER BY p.sort_order DESC,p.id DESC LIMIT 1`;
}
export const menuTail = productTail(null, true);

type Order = {
  revision: number;
  updated: number;
  tailId: string | null;
  tail: number;
  hasRoom: number;
};

// Check admission with the advisory revision, then repeat it inside the
// atomic guard alongside the revision and exact tail (including ties).
export async function readOrder(
  db: D1Database,
  { tailQuery, addsMember }: { tailQuery?: SQL; addsMember: boolean },
) {
  const source = tailQuery
    ? sql`FROM menu_order o LEFT JOIN (${tailQuery}) t ON true WHERE o.id=1`
    : sql`FROM menu_order o WHERE o.id=1`;
  const position = tailQuery
    ? sql`t.id AS tailId, coalesce(t.sort_order,0) AS tail`
    : sql`NULL AS tailId, 0 AS tail`;
  const order = await drizzle(db)
    .get<Order>(sql`SELECT o.order_version AS revision,
    o.last_updated_at AS updated, ${position},
    ${addsMember ? menuHasRoom : sql`1`} AS hasRoom ${source}`);
  const { revision, updated, tailId, tail } = order;
  const next = advance(revision);
  const guard: Assertion = {
    reason: "MEMBERSHIP_CHANGED",
    condition: sql`EXISTS(SELECT 1 ${source} AND o.order_version=${revision}
      AND o.last_updated_at=${updated}
      ${addsMember ? sql`AND ${menuHasRoom}` : sql.empty()}
      ${tailQuery ? sql`AND t.id IS ${tailId} AND coalesce(t.sort_order,0)=${tail}` : sql.empty()})`,
  };
  return {
    tail,
    updated,
    hasRoom: order.hasRoom === 1,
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
