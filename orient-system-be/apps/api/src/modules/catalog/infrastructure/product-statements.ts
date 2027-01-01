import { sql, type SQL } from "drizzle-orm";
import {
  normalizedName,
  scaleStock,
} from "../../../../../../packages/catalog/values.ts";
import type { WriteStep } from "../../idempotency/index.ts";
import type { NamedProduct } from "../application/products.ts";
import type { Product } from "../domain/models.ts";
import { sameInventory, sameMenu } from "../domain/product-change.ts";

function scaled(value: number | null) {
  if (value === null) return null;
  const result = scaleStock(value);
  if (result === null) throw new RangeError("Invalid stock");
  return result;
}

export function activeCategory(id: string, name: string | null) {
  return sql`EXISTS(SELECT 1 FROM categories WHERE id=${id} AND deleted_at IS NULL AND name=${name})`;
}

// The two configuration primary keys make these joins at most one row.
// Check absence explicitly. A disabled row is still part of the snapshot.
export function productState(p: NamedProduct) {
  const m = p.menu,
    i = p.inventory;
  return sql`EXISTS(SELECT 1 FROM products p
    LEFT JOIN product_menu m ON m.product_id=p.id
    LEFT JOIN product_inventory i ON i.product_id=p.id
    WHERE p.id=${p.id} AND p.version=${p.version}
    AND p.name=${p.name} AND p.normalized_name=${normalizedName(p.name)}
    AND p.description IS ${p.description} AND p.subtitle IS ${p.subtitle}
    AND p.category_id IS ${p.categoryId}
    AND p.image_key IS ${p.imageKey} AND p.image_url IS ${p.imageUrl}
    AND p.purchase_price IS ${p.purchasePrice} AND p.sale_price IS ${p.salePrice}
    AND p.sort_order=${p.sortOrder} AND p.created_at=${p.createdAt.getTime()}
    AND p.last_updated_at=${p.lastUpdatedAt.getTime()} AND p.deleted_at IS ${p.deletedAt?.getTime() ?? null}
    AND ${m ? sql`m.is_enabled=${Number(m.isEnabled)} AND m.is_available=${Number(m.isAvailable)}` : sql`m.product_id IS NULL`}
    AND ${
      i
        ? sql`i.is_enabled=${Number(i.isEnabled)} AND i.unit=${i.unit}
      AND i.stock_quantity_scaled=${scaled(i.stockQuantity)} AND i.minimum_stock_scaled IS ${scaled(i.minimumStock)}`
        : sql`i.product_id IS NULL`
    }
    ${p.categoryId === null ? sql.empty() : sql`AND ${activeCategory(p.categoryId, p.categoryName)}`})`;
}

function parent(current: Product | null, p: Product): SQL {
  const time = p.lastUpdatedAt.getTime();
  if (!current)
    return sql`INSERT INTO products
    (id,name,normalized_name,subtitle,description,category_id,image_key,image_url,purchase_price,sale_price,sort_order,created_at,last_updated_at)
    VALUES(${p.id},${p.name},${normalizedName(p.name)},${p.subtitle},${p.description},${p.categoryId},${p.imageKey},${p.imageUrl},${p.purchasePrice},${p.salePrice},${p.sortOrder},${time},${time})`;
  const guard = sql`WHERE id=${current.id} AND deleted_at IS NULL AND version=${current.version}`;
  if (p.deletedAt)
    return sql`UPDATE products SET version=${p.version},last_updated_at=${time},deleted_at=${time} ${guard}`;
  return sql`UPDATE products SET version=${p.version},last_updated_at=${time},
    name=${p.name},normalized_name=${normalizedName(p.name)},subtitle=${p.subtitle},description=${p.description},
    category_id=${p.categoryId},image_key=${p.imageKey},image_url=${p.imageUrl},purchase_price=${p.purchasePrice},sale_price=${p.salePrice},sort_order=${p.sortOrder} ${guard}`;
}

export function productSteps(
  current: Product | null,
  p: Product,
): [WriteStep, ...WriteStep[]] {
  const steps: [WriteStep, ...WriteStep[]] = [
    { statement: parent(current, p), expectedChanges: 1 },
  ];
  const { id, menu, inventory } = p;
  if (menu && !sameMenu(current?.menu ?? null, menu)) {
    const enabled = Number(menu.isEnabled),
      available = Number(menu.isAvailable);
    steps.push({
      expectedChanges: 1,
      statement: current?.menu
        ? sql`UPDATE product_menu SET is_enabled=${enabled},is_available=${available} WHERE product_id=${id}`
        : sql`INSERT INTO product_menu(product_id,is_enabled,is_available) VALUES(${id},${enabled},${available})`,
    });
  }
  if (inventory && !sameInventory(current?.inventory ?? null, inventory)) {
    const enabled = Number(inventory.isEnabled),
      quantity = scaled(inventory.stockQuantity),
      minimum = scaled(inventory.minimumStock);
    steps.push({
      expectedChanges: 1,
      statement: current?.inventory
        ? sql`UPDATE product_inventory SET is_enabled=${enabled},unit=${inventory.unit},stock_quantity_scaled=${quantity},minimum_stock_scaled=${minimum} WHERE product_id=${id}`
        : sql`INSERT INTO product_inventory(product_id,is_enabled,unit,stock_quantity_scaled,minimum_stock_scaled)
      VALUES(${id},${enabled},${inventory.unit},${quantity},${minimum})`,
    });
  }
  return steps;
}
