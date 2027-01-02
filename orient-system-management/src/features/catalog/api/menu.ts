import {
  maxMenuEntities,
  menuPath,
  orderPath,
  type MenuOrder,
} from "../../../shared/api/catalog";
import type { ApiClient } from "../../../shared/api/client";
import type { WriteAction } from "../../operations";
import { isCategory, type CategoryDTO } from "./categories";
import { hasFields, isCount, type CatalogItem } from "./fields";
import { isProduct, type ProductDTO } from "./products";

export type MenuSnapshot = {
  orderVersion: number;
  categories: CategoryDTO[];
  products: ProductDTO[];
};

function precedes(a: CatalogItem | undefined, b: CatalogItem) {
  if (!a) return false;
  return (
    a.sortOrder < b.sortOrder || (a.sortOrder === b.sortOrder && a.id < b.id)
  );
}

export function decodeMenu(
  body: unknown,
  origin: string,
): MenuSnapshot | undefined {
  if (
    !hasFields(body, ["data"]) ||
    !hasFields(body.data, ["orderVersion", "categories", "products"])
  )
    return;
  const { orderVersion, categories, products } = body.data;
  if (
    !isCount(orderVersion) ||
    !orderVersion ||
    !Array.isArray(categories) ||
    !Array.isArray(products) ||
    categories.length + products.length > maxMenuEntities ||
    !categories.every(isCategory) ||
    !products.every(
      (p): p is ProductDTO => isProduct(p, origin) && !!p.menu?.isEnabled,
    )
  )
    return;
  const positions = new Map<string, number>();
  for (const [index, category] of categories.entries()) {
    if (
      positions.has(category.id) ||
      (index && !precedes(categories[index - 1], category))
    )
      return;
    positions.set(category.id, index);
  }
  const seen = new Set<string>();
  let lastGroup = -1;
  for (const [index, product] of products.entries()) {
    const group =
      product.categoryId === null
        ? categories.length
        : positions.get(product.categoryId);
    if (
      group === undefined ||
      (categories[group]?.name ?? null) !== product.categoryName ||
      seen.has(product.id) ||
      group < lastGroup ||
      (group === lastGroup && !precedes(products[index - 1], product))
    )
      return;
    seen.add(product.id);
    lastGroup = group;
  }
  return { orderVersion, categories, products };
}

export function getMenu(api: ApiClient, signal: AbortSignal) {
  return api(menuPath, { method: "GET", signal }, (body) =>
    decodeMenu(body, api.apiBaseUrl),
  );
}

// Unchanged drafts exit locally. Every dispatched order must advance once.
export function reorderMenu(
  json: MenuOrder,
  commit: () => undefined,
): WriteAction<number> {
  const expected = json.expectedOrderVersion + 1;
  return {
    path: orderPath,
    method: "PATCH",
    json,
    commit,
    decode(body) {
      if (
        hasFields(body, ["data"]) &&
        hasFields(body.data, ["orderVersion"]) &&
        isCount(body.data.orderVersion) &&
        body.data.orderVersion === expected
      )
        return expected;
    },
  };
}
