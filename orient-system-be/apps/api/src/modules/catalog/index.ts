import type { Bindings } from "../../env.ts";
import { categoryOperations } from "./application/categories.ts";
import { categoryReads } from "./infrastructure/reads.ts";
import { categoryWrites } from "./infrastructure/writes.ts";
import { acceptsCategory, categoryData } from "./presentation/category.ts";

import { productOperations } from "./application/products.ts";
import { productReads } from "./infrastructure/product-reads.ts";
import { productWrites } from "./infrastructure/product-writes.ts";
import { acceptsProduct, productData } from "./presentation/product.ts";

export { CatalogRequestError } from "./application/execute.ts";
export {
  catalogPreflight,
  categoryRoutes,
  productRoutes,
} from "./presentation/routes.ts";

export function createCategories({ DB }: Bindings) {
  const reads = categoryReads(DB);
  return categoryOperations(
    reads,
    categoryWrites(DB, reads, categoryData, acceptsCategory),
  );
}

export function createProducts({ DB }: Bindings) {
  const reads = productReads(DB);
  return productOperations(
    reads,
    productWrites(DB, reads, productData, acceptsProduct),
  );
}
