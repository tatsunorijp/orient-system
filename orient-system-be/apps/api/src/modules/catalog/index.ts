import { menuOperations } from "./application/menu.ts";
import { menuReads } from "./infrastructure/menu-reads.ts";
import { menuWrite } from "./infrastructure/menu-writes.ts";
import {
  reorderMenuResponse,
  mediaUploadResponse,
} from "../../../../../packages/contracts/catalog.ts";
import { imageUrl } from "./domain/image.ts";
import { mediaOperations } from "./application/media.ts";
import { imageStorage } from "./infrastructure/r2.ts";
import { mediaStore } from "./infrastructure/media-writes.ts";
import { maintainImages } from "./infrastructure/media-cleanup.ts";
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
  mediaRoutes,
  catalogStreamLimit,
  menuRoutes,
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

export function createMedia({ DB, MEDIA, API_ORIGIN }: Bindings) {
  return mediaOperations(
    mediaStore(DB, API_ORIGIN, (value) => {
      const result = mediaUploadResponse.safeParse(value);
      if (!result.success) return false;
      const { url, key } = result.data.data;
      return url === imageUrl(API_ORIGIN, key);
    }),
    imageStorage(MEDIA),
  );
}
export function cleanupMedia({ DB, MEDIA }: Bindings) {
  return maintainImages(DB, imageStorage(MEDIA));
}

export function createProducts({ DB, API_ORIGIN }: Bindings) {
  const reads = productReads(DB);
  return productOperations(
    reads,
    productWrites(DB, reads, productData, acceptsProduct, API_ORIGIN),
  );
}

export function createMenu({ DB, API_ORIGIN }: Bindings) {
  return menuOperations(
    menuReads(DB, API_ORIGIN),
    menuWrite(DB, (value) => reorderMenuResponse.safeParse(value).success),
  );
}
