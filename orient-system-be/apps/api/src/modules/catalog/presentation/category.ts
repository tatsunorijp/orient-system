import {
  categoryResponse,
  type CategoryDTO,
} from "../../../../../../packages/contracts/catalog.ts";
import type { CountedCategory } from "../domain/category.ts";

export function categoryData(category: CountedCategory): CategoryDTO {
  return {
    id: category.id,
    name: category.name,
    description: category.description,
    sortOrder: category.sortOrder,
    version: category.version,
    createdAt: category.createdAt.toISOString(),
    lastUpdatedAt: category.lastUpdatedAt.toISOString(),
    productCount: category.productCount,
  };
}

export function acceptsCategory(value: unknown) {
  return categoryResponse.safeParse(value).success;
}
