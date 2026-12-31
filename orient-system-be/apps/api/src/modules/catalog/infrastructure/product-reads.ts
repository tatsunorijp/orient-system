import { and, count, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { unscaleStock } from "../../../../../../packages/catalog/values.ts";
import {
  products as p,
  categories as c,
  productMenu as m,
  productInventory as i,
} from "../../../../../../packages/database/schema.ts";
import { runOperation } from "../../../shared/failure.ts";
import type {
  NamedProduct,
  ProductPage,
  ProductReads,
} from "../application/products.ts";

function filterByStatus(status: ProductPage["status"]) {
  switch (status) {
    case "menu":
      return eq(m.isEnabled, true);
    case "not_menu":
      return or(isNull(m.productId), eq(m.isEnabled, false));
    case "out_of_stock":
      return and(eq(i.isEnabled, true), eq(i.stockQuantityScaled, 0));
    case "low_stock":
      return and(
        eq(i.isEnabled, true),
        gt(i.stockQuantityScaled, 0),
        lte(i.stockQuantityScaled, i.minimumStockScaled),
      );
  }
}

export function productReads(db: D1Database): ProductReads {
  const store = drizzle(db);
  // D1 batch rows are keyed by SQL column name. Alias overlapping joins
  // before Drizzle reconstructs the positional projection.
  const projection = () =>
    store
      .select({
        id: p.id,
        name: p.name,
        subtitle: p.subtitle,
        description: p.description,
        categoryId: p.categoryId,
        categoryName: sql<string | null>`${c.name}`.as("category_name"),
        imageKey: p.imageKey,
        imageUrl: p.imageUrl,
        purchasePrice: p.purchasePrice,
        salePrice: p.salePrice,
        sortOrder: p.sortOrder,
        version: p.version,
        createdAt: p.createdAt,
        lastUpdatedAt: p.lastUpdatedAt,
        deletedAt: p.deletedAt,
        menu: {
          isAvailable: m.isAvailable,
          isEnabled: sql`${m.isEnabled}`
            .mapWith(m.isEnabled)
            .as("menu_enabled"),
        },
        inventory: {
          isEnabled: i.isEnabled,
          unit: i.unit,
          stockQuantityScaled: i.stockQuantityScaled,
          minimumStockScaled: i.minimumStockScaled,
        },
      })
      .from(p)
      .leftJoin(c, and(eq(c.id, p.categoryId), isNull(c.deletedAt)))
      .leftJoin(m, eq(m.productId, p.id))
      .leftJoin(i, eq(i.productId, p.id));

  function decode({
    inventory,
    ...row
  }: Awaited<ReturnType<typeof projection>>[number]): NamedProduct {
    if ((row.categoryId === null) !== (row.categoryName === null))
      throw new RangeError("Invalid product category");
    return {
      ...row,
      inventory: inventory && {
        isEnabled: inventory.isEnabled,
        unit: inventory.unit,
        stockQuantity: unscaleStock(inventory.stockQuantityScaled),
        minimumStock:
          inventory.minimumStockScaled === null
            ? null
            : unscaleStock(inventory.minimumStockScaled),
      },
    };
  }

  return {
    list({ q, status, categoryId, limit, offset }) {
      const filter = and(
        isNull(p.deletedAt),
        q === undefined ? undefined : sql`instr(${p.normalizedName}, ${q}) > 0`,
        categoryId === "uncategorized"
          ? isNull(p.categoryId)
          : categoryId
            ? eq(p.categoryId, categoryId)
            : undefined,
        filterByStatus(status),
      );
      const total = store.select({ total: count() }).from(p);
      if (status === "menu" || status === "not_menu")
        total.leftJoin(m, eq(m.productId, p.id));
      else if (status) total.leftJoin(i, eq(i.productId, p.id));
      return runOperation("database", async () => {
        const [rows, [summary]] = await store.batch([
          projection()
            .where(filter)
            .orderBy(p.normalizedName, p.id)
            .limit(limit)
            .offset(offset),
          total.where(filter),
        ]);
        return { products: rows.map(decode), total: summary.total };
      });
    },
    find(id) {
      return runOperation("database", async () => {
        const row = await projection()
          .where(and(eq(p.id, id), isNull(p.deletedAt)))
          .get();
        return row ? decode(row) : null;
      });
    },
    async categoryName(id) {
      const row = await store
        .select({ name: c.name })
        .from(c)
        .where(and(eq(c.id, id), isNull(c.deletedAt)))
        .get();
      return row?.name ?? null;
    },
  };
}
