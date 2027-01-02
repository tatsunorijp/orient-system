import { sql, type SQL } from "drizzle-orm";
import { administrators } from "../../access/index.ts";
import {
  createD1Write,
  type Assertion,
  type WriteStep,
} from "../../idempotency/index.ts";
import type { Replacement } from "../application/menu.ts";
import { CatalogRequestError } from "../application/execute.ts";
import { planOrder, type MenuState, type Position } from "../domain/menu.ts";
import { readPositions } from "./menu-reads.ts";
import { tupleChunks } from "./tuples.ts";

const members = sql`FROM products p JOIN product_menu m ON m.product_id=p.id
  WHERE p.deleted_at IS NULL AND m.is_enabled=1`;

function proof(state: MenuState): [SQL, ...SQL[]] {
  // Counts exclude additional identities. Every expected tuple must match
  // its indexed row, including the original group, even across chunk edges.
  const tuple = (row: Position) => [
    row.id,
    row.sortOrder,
    row.version,
    row.lastUpdatedAt.getTime(),
  ];
  const categories = tupleChunks(state.categories, tuple);
  const products = tupleChunks(state.products, (p) => [
    ...tuple(p),
    p.categoryId,
    Number(p.isAvailable),
  ]);
  return [
    sql`EXISTS(SELECT 1 FROM menu_order WHERE id=1 AND order_version=${state.orderVersion}
      AND last_updated_at=${state.lastUpdatedAt.getTime()})
      AND (SELECT count(*) FROM categories WHERE deleted_at IS NULL)=${state.categories.length}
      AND (SELECT count(*) ${members})=${state.products.length}`,
    ...categories.map(
      ({ json }) => sql`NOT EXISTS(
      SELECT 1 FROM json_each(${json}) t WHERE NOT EXISTS(
        SELECT 1 FROM categories WHERE id=(t.value ->> 0) AND deleted_at IS NULL
          AND sort_order=(t.value ->> 1) AND version=(t.value ->> 2)
          AND last_updated_at=(t.value ->> 3)))`,
    ),
    ...products.map(
      ({ json }) => sql`NOT EXISTS(
      SELECT 1 FROM json_each(${json}) t WHERE NOT EXISTS(
        SELECT 1 ${members} AND p.id=(t.value ->> 0)
          AND p.sort_order=(t.value ->> 1) AND p.version=(t.value ->> 2)
          AND p.last_updated_at=(t.value ->> 3) AND p.category_id IS (t.value ->> 4)
          AND m.is_available=(t.value ->> 5)))`,
    ),
  ];
}

function updates(
  table: "products" | "categories",
  before: Position[],
  after: Position[],
  time: number,
): WriteStep[] {
  // The planner preserves row alignment and changes only positions and metadata.
  const changes = after.flatMap((row, index) => {
    const old = before[index];
    return row.sortOrder === old.sortOrder
      ? []
      : [[row.id, row.sortOrder, old.version, old.sortOrder]];
  });
  const enabled =
    table === "products"
      ? sql`AND EXISTS(SELECT 1 FROM product_menu
    WHERE product_id=target.id AND is_enabled=1)`
      : sql.empty();
  return tupleChunks(changes, (row) => row).map(({ json, count }) => ({
    expectedChanges: count,
    statement: sql`UPDATE ${sql.identifier(table)} AS target
      SET sort_order=(t.value ->> 1),version=target.version+1,last_updated_at=${time}
      FROM json_each(${json}) t
      WHERE target.id=(t.value ->> 0) AND target.deleted_at IS NULL
        AND target.version=(t.value ->> 2) AND target.sort_order=(t.value ->> 3)
        AND target.last_updated_at<=${time} ${enabled}`,
  }));
}

export function menuWrite(
  db: D1Database,
  accepts: (value: unknown) => boolean,
) {
  return createD1Write<Replacement>(
    db,
    {
      name: "catalog.menu.reorder.v1",
      method: "PATCH",
      roles: administrators,
      status: 200,
      accepts,
    },
    async ({ body }) => {
      const before = await readPositions(db);
      const after = planOrder(before, body, Date.now());
      if (typeof after === "string")
        return { kind: "rejected", error: new CatalogRequestError(after) };
      const preconditions: [Assertion, ...Assertion[]] = [
        {
          reason: "VERSION_MISMATCH",
          condition: sql`EXISTS(SELECT 1 FROM menu_order WHERE id=1
        AND order_version=${before.orderVersion})`,
        },
        ...proof(before).map((condition): Assertion => ({
          reason: "MEMBERSHIP_CHANGED",
          condition,
        })),
      ];
      const response = { data: { orderVersion: after.orderVersion } };
      if (after === before) return { kind: "noop", preconditions, response };
      const time = after.lastUpdatedAt.getTime();
      return {
        kind: "change",
        preconditions,
        response,
        writes: [
          {
            statement: sql`UPDATE menu_order SET order_version=${after.orderVersion},last_updated_at=${time}
          WHERE id=1 AND order_version=${before.orderVersion}
          AND last_updated_at=${before.lastUpdatedAt.getTime()}`,
            expectedChanges: 1,
          },
          ...updates("categories", before.categories, after.categories, time),
          ...updates("products", before.products, after.products, time),
        ],
        postconditions: proof(after),
        audit: { action: "menu.reordered", resourceId: "1" },
      };
    },
  );
}
