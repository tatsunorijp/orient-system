import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { OperationFailure, runOperation } from "../../../shared/failure.ts";
import type { StoredImage } from "../domain/image.ts";

export const projection = sql`object_key AS key,generation,sha256,content_type AS contentType,size_bytes AS sizeBytes`;
export const unreferenced = (key: string) =>
  sql`NOT EXISTS(SELECT 1 FROM products WHERE image_key=${key})`;

const readyJoin = sql`FROM media_assets a JOIN media_intents i ON i.object_key=a.key
  AND i.state='ready' AND i.content_type=a.content_type AND i.size_bytes=a.size_bytes
  AND i.actor_id=a.created_by_user_id`;
export const readyImage = (key: string) =>
  sql`EXISTS(SELECT 1 ${readyJoin} WHERE a.key=${key})`;

// SQL equivalent of publiclyVisible. An enabled inventory with zero stock
// disqualifies only its own reference. Historical rows never publish bytes.
const published = sql`EXISTS(SELECT 1 FROM products p
  JOIN product_menu m ON m.product_id=p.id
  LEFT JOIN product_inventory v ON v.product_id=p.id
  WHERE p.image_key=a.key AND p.deleted_at IS NULL AND p.sale_price IS NOT NULL
  AND m.is_enabled=1 AND m.is_available=1
  AND (v.product_id IS NULL OR v.is_enabled=0 OR v.stock_quantity_scaled>0))`;

export function findImage(db: D1Database, key: string, publicRead: boolean) {
  return runOperation("database", async () => {
    const image = await drizzle(db)
      .get<StoredImage>(sql`SELECT a.key,i.generation,i.sha256,
      a.content_type AS contentType,a.size_bytes AS sizeBytes ${readyJoin}
      WHERE a.key=${key} ${publicRead ? sql`AND ${published}` : sql.empty()}`);
    if (
      !image &&
      !publicRead &&
      (await drizzle(db).get(sql`SELECT 1 FROM media_assets WHERE key=${key}`))
    )
      throw new OperationFailure("database");
    return image ?? null;
  });
}

export const safeRetirement = sql`NOT EXISTS(SELECT 1 FROM media_assets WHERE key=media_intents.object_key)
  AND NOT EXISTS(SELECT 1 FROM products WHERE image_key=media_intents.object_key)`;

export async function retiredImage(db: D1Database, key: string) {
  return (
    (await drizzle(db)
      .get<StoredImage>(sql`SELECT ${projection} FROM media_intents
    WHERE object_key=${key} AND state='retired' AND ${safeRetirement}`)) ?? null
  );
}
