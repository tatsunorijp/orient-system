import { sql } from "drizzle-orm";

// SQL counterpart of publiclyVisible, shared by menu and media reads.
// A separate active-category check distinguishes corruption from a null group.
export const publicationSource = sql`FROM products p
  JOIN product_menu m ON m.product_id=p.id
  LEFT JOIN product_inventory v ON v.product_id=p.id`;
export const visible = sql`p.deleted_at IS NULL AND p.sale_price IS NOT NULL
  AND m.is_enabled=1 AND m.is_available=1
  AND (v.product_id IS NULL OR v.is_enabled=0 OR v.stock_quantity_scaled>0)`;
