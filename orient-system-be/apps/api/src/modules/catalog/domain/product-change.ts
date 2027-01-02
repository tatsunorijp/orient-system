import type { Product } from "./models.ts";
import { mergeConfiguration, type ConfigurationChanges } from "./product.ts";

export type ProductFields = Pick<
  Product,
  | "name"
  | "subtitle"
  | "description"
  | "categoryId"
  | "menu"
  | "inventory"
  | "purchasePrice"
  | "salePrice"
>;
export type ProductPatch = Partial<
  Pick<ProductFields, "name" | "subtitle" | "description" | "categoryId">
> &
  ConfigurationChanges;

export function sameMenu(a: Product["menu"], b: Product["menu"]) {
  return a?.isEnabled === b?.isEnabled && a?.isAvailable === b?.isAvailable;
}
export function sameInventory(
  a: Product["inventory"],
  b: Product["inventory"],
) {
  return (
    a?.isEnabled === b?.isEnabled &&
    a?.unit === b?.unit &&
    a?.stockQuantity === b?.stockQuantity &&
    a?.minimumStock === b?.minimumStock
  );
}

export function mergeProduct(
  current: Product,
  patch: ProductPatch,
): ProductFields {
  const next = {
    name: patch.name ?? current.name,
    subtitle: patch.subtitle === undefined ? current.subtitle : patch.subtitle,
    description:
      patch.description === undefined ? current.description : patch.description,
    categoryId:
      patch.categoryId === undefined ? current.categoryId : patch.categoryId,
    ...mergeConfiguration(current, patch),
  };
  if (
    next.name === current.name &&
    next.subtitle === current.subtitle &&
    next.description === current.description &&
    next.categoryId === current.categoryId &&
    next.purchasePrice === current.purchasePrice &&
    next.salePrice === current.salePrice &&
    sameMenu(next.menu, current.menu) &&
    sameInventory(next.inventory, current.inventory)
  )
    return current;
  return next;
}

// null denotes creation on the left and deletion on the right.
export function productOrder(
  current: Product | null,
  next: ProductFields | null,
) {
  const wasEnabled = current?.menu?.isEnabled === true;
  const enabled = next?.menu?.isEnabled === true;
  const addsMember = enabled && !wasEnabled;
  const moved =
    current !== null && next !== null && current.categoryId !== next.categoryId;
  return {
    enabled,
    addsMember,
    append: next !== null && (!current || moved || addsMember),
    structural: wasEnabled !== enabled || (enabled && moved),
  };
}
