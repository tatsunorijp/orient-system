import {
  productResponse,
  type ProductDTO,
} from "../../../../../../packages/contracts/catalog.ts";
import type { NamedProduct } from "../application/products.ts";
import { stockStatus } from "../domain/product.ts";

export function productData(p: NamedProduct): ProductDTO {
  return {
    id: p.id,
    name: p.name,
    subtitle: p.subtitle,
    description: p.description,
    categoryId: p.categoryId,
    categoryName: p.categoryName,
    imageKey: p.imageKey,
    imageUrl: p.imageUrl,
    purchasePrice: p.purchasePrice,
    salePrice: p.salePrice,
    menu: p.menu,
    inventory: p.inventory,
    stockStatus: stockStatus(p.inventory),
    sortOrder: p.sortOrder,
    version: p.version,
    createdAt: p.createdAt.toISOString(),
    lastUpdatedAt: p.lastUpdatedAt.toISOString(),
  };
}

export function acceptsProduct(value: unknown) {
  return productResponse.safeParse(value).success;
}
