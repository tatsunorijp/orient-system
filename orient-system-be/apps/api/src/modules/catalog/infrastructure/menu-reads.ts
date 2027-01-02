import { and, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { maxMenuEntities } from "../../../../../../packages/catalog/values.ts";
import {
  categories as c,
  products as p,
  menuOrder,
  productMenu as m,
} from "../../../../../../packages/database/schema.ts";
import { OperationFailure, runOperation } from "../../../shared/failure.ts";
import type { MenuReads } from "../application/menu.ts";
import type { MenuState } from "../domain/menu.ts";
import { imageUrl } from "../domain/image.ts";
import { categoryProjection } from "./reads.ts";
import { productProjection, decodeProduct } from "./product-reads.ts";
import { publicationSource, visible } from "./publication.ts";

const limit = maxMenuEntities + 1;
const active = isNull(c.deletedAt);
const enabled = and(isNull(p.deletedAt), eq(m.isEnabled, true));
const revision = (store: ReturnType<typeof drizzle>) =>
  store
    .select({
      orderVersion: menuOrder.orderVersion,
      lastUpdatedAt: menuOrder.lastUpdatedAt,
    })
    .from(menuOrder)
    .where(eq(menuOrder.id, 1));

function capacity(categories: number, products: number) {
  if (categories + products > maxMenuEntities)
    throw new OperationFailure("database");
}

export async function readPositions(db: D1Database): Promise<MenuState> {
  const store = drizzle(db);
  const [[order], categories, products] = await store.batch([
    revision(store),
    store
      .select({
        id: c.id,
        version: c.version,
        sortOrder: c.sortOrder,
        lastUpdatedAt: c.lastUpdatedAt,
      })
      .from(c)
      .where(active)
      .orderBy(c.sortOrder, c.id)
      .limit(limit),
    store
      .select({
        id: p.id,
        version: p.version,
        sortOrder: p.sortOrder,
        lastUpdatedAt: p.lastUpdatedAt,
        categoryId: p.categoryId,
        isAvailable: m.isAvailable,
      })
      .from(p)
      .innerJoin(m, eq(m.productId, p.id))
      .where(enabled)
      .orderBy(p.categoryId, p.sortOrder, p.id)
      .limit(limit),
  ]);
  capacity(categories.length, products.length);
  if (!order) throw new OperationFailure("database");
  return { ...order, categories, products };
}

type Published = Awaited<ReturnType<MenuReads["published"]>>;
type VisibleRow = Published["products"][number] & {
  categoryName: string | null;
  categoryDescription: string | null;
};

export function menuReads(db: D1Database, origin: string): MenuReads {
  const store = drizzle(db);
  return {
    admin: () =>
      runOperation("database", async () => {
        const [[order], categories, rows] = await store.batch([
          revision(store),
          store
            .select(categoryProjection)
            .from(c)
            .where(active)
            .orderBy(c.sortOrder, c.id)
            .limit(limit),
          productProjection(store)
            .where(enabled)
            .orderBy(isNull(p.categoryId), c.sortOrder, c.id, p.sortOrder, p.id)
            .limit(limit),
        ]);
        capacity(categories.length, rows.length);
        if (!order) throw new OperationFailure("database");
        return {
          orderVersion: order.orderVersion,
          categories,
          products: rows.map(decodeProduct),
        };
      }),
    published: () =>
      runOperation("database", async () => {
        // One result set gives the relative category order and the exact set
        // of visible groups. Never select the asset key or a private DTO.
        const rows = await store.all<VisibleRow>(sql`SELECT
        p.id,p.category_id AS categoryId,p.name,p.subtitle,p.description,p.sale_price AS salePrice,
        CASE WHEN p.image_key IS NULL OR p.image_url=(${imageUrl(origin, "")} || p.image_key)
          THEN p.image_url ELSE '' END AS imageUrl,
        c.name AS categoryName,c.description AS categoryDescription
        ${publicationSource}
        LEFT JOIN categories c ON c.id=p.category_id AND c.deleted_at IS NULL
        WHERE ${visible}
        ORDER BY p.category_id IS NULL,c.sort_order,c.id,p.sort_order,p.id LIMIT ${limit}`);
        const groups = new Map<string, Published["categories"][number]>();
        const products = rows.map((row) => {
          const {
            id,
            categoryId,
            name,
            subtitle,
            description,
            imageUrl,
            salePrice,
          } = row;
          if (categoryId !== null) {
            if (row.categoryName === null)
              throw new OperationFailure("database");
            groups.set(categoryId, {
              id: categoryId,
              name: row.categoryName,
              description: row.categoryDescription,
            });
          }
          return {
            id,
            categoryId,
            name,
            subtitle,
            description,
            imageUrl,
            salePrice,
          };
        });
        capacity(groups.size, products.length);
        return { categories: [...groups.values()], products };
      }),
  };
}
