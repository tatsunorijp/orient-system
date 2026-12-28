import type { Bindings } from "../../env.ts";
import { categoryOperations } from "./application/categories.ts";
import { categoryReads } from "./infrastructure/reads.ts";
import { categoryWrites } from "./infrastructure/writes.ts";
import { acceptsCategory, categoryData } from "./presentation/category.ts";

export { CategoryError } from "./application/categories.ts";
export { categoryPreflight, categoryRoutes } from "./presentation/routes.ts";

export function createCategories({ DB }: Bindings) {
  const reads = categoryReads(DB);
  return categoryOperations(
    reads,
    categoryWrites(DB, reads, categoryData, acceptsCategory),
  );
}
