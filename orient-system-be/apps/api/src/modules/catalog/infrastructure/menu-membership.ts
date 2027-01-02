import { sql } from "drizzle-orm";
import { maxMenuEntities } from "../../../../../../packages/catalog/values.ts";

export const activeCategories = sql`FROM categories WHERE deleted_at IS NULL`;
export const enabledMembers = sql`FROM products p JOIN product_menu m ON m.product_id=p.id
  WHERE p.deleted_at IS NULL AND m.is_enabled=1`;

// Each admission adds exactly one entity. Stop at the first row that rules
// it out, without sorting, materializing DTOs or counting the rest of an import.
export const menuHasRoom = sql`NOT EXISTS(
  SELECT 1 ${activeCategories}
  UNION ALL SELECT 1 ${enabledMembers}
  LIMIT 1 OFFSET ${maxMenuEntities - 1})`;
