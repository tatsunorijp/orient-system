import { and, count, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { categories as c } from "../../../../../../packages/database/schema.ts";
import { runOperation } from "../../../shared/failure.ts";
import type { CategoryReads } from "../application/categories.ts";

export const categoryProjection = {
  id: c.id,
  name: c.name,
  description: c.description,
  sortOrder: c.sortOrder,
  version: c.version,
  createdAt: c.createdAt,
  lastUpdatedAt: c.lastUpdatedAt,
  deletedAt: c.deletedAt,
  productCount: sql<number>`(SELECT count(*) FROM products
    WHERE category_id=categories.id AND deleted_at IS NULL)`.as(
    "product_count",
  ),
};

export function categoryReads(db: D1Database): CategoryReads {
  const store = drizzle(db);
  return {
    list({ q, offset, limit }) {
      const filter = and(
        isNull(c.deletedAt),
        q === undefined ? undefined : sql`instr(${c.normalizedName}, ${q}) > 0`,
      );
      return runOperation("database", async () => {
        const [categories, [summary]] = await store.batch([
          store
            .select(categoryProjection)
            .from(c)
            .where(filter)
            .orderBy(c.normalizedName, c.id)
            .limit(limit)
            .offset(offset),
          store.select({ total: count() }).from(c).where(filter),
        ]);
        return { categories, total: summary.total };
      });
    },
    find(id) {
      return runOperation(
        "database",
        async () =>
          (await store
            .select(categoryProjection)
            .from(c)
            .where(and(eq(c.id, id), isNull(c.deletedAt)))
            .get()) ?? null,
      );
    },
  };
}
