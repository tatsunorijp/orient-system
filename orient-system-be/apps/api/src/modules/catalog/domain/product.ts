import {
  hasMenuPrice,
  validPrice,
  validQuantities,
  type StockStatus,
} from "../../../../../../packages/catalog/values.ts";
import type {
  InventoryConfiguration,
  MenuConfiguration,
  Product,
} from "./models.ts";

type Configuration = Pick<
  Product,
  "menu" | "inventory" | "purchasePrice" | "salePrice"
>;
type Changes = Partial<Pick<Configuration, "purchasePrice" | "salePrice">> & {
  menu?: Partial<MenuConfiguration> | null;
  inventory?: Partial<InventoryConfiguration> | null;
};

function mergeMenu(current: Configuration["menu"], change: Changes["menu"]) {
  if (change === undefined) return current;
  if (change === null) {
    if (current) throw new RangeError("Cannot remove saved menu configuration");
    return null;
  }
  const isEnabled = change.isEnabled ?? current?.isEnabled;
  if (isEnabled === undefined)
    throw new RangeError("Menu requires an enabled flag");
  return {
    isEnabled,
    isAvailable: change.isAvailable ?? current?.isAvailable ?? true,
  };
}

function mergeInventory(current: Configuration, change: Changes) {
  const previous = current.inventory;
  const patch = change.inventory;
  if (patch === undefined) return previous;
  if (patch === null) {
    if (previous)
      throw new RangeError("Cannot remove saved inventory configuration");
    return null;
  }
  const unit = patch.unit ?? previous?.unit;
  const stockQuantity = patch.stockQuantity ?? previous?.stockQuantity;
  const isEnabled = patch.isEnabled ?? previous?.isEnabled;
  if (
    unit === undefined ||
    stockQuantity === undefined ||
    isEnabled === undefined
  )
    throw new RangeError("Incomplete inventory configuration");
  if (previous && unit !== previous.unit) {
    if (patch.stockQuantity === undefined || patch.minimumStock === undefined)
      throw new RangeError("Unit change requires new quantities");
    if (current.purchasePrice !== null && change.purchasePrice === undefined)
      throw new RangeError("Confirm purchase price for the new unit");
  }
  const minimumStock =
    patch.minimumStock === undefined
      ? (previous?.minimumStock ?? null)
      : patch.minimumStock;
  return { isEnabled, unit, stockQuantity, minimumStock };
}

// Only merge configuration and price fields. Image association and persistence
// metadata belong to the guarded write, outside this policy.
export function mergeConfiguration(
  current: Configuration,
  change: Changes,
): Configuration {
  const next = {
    menu: mergeMenu(current.menu, change.menu),
    inventory: mergeInventory(current, change),
    purchasePrice:
      change.purchasePrice === undefined
        ? current.purchasePrice
        : change.purchasePrice,
    salePrice:
      change.salePrice === undefined ? current.salePrice : change.salePrice,
  };
  if (
    !validPrice(next.purchasePrice) ||
    !validPrice(next.salePrice) ||
    !hasMenuPrice(next)
  )
    throw new RangeError("Invalid product prices");
  if (next.inventory && !validQuantities(next.inventory))
    throw new RangeError("Invalid inventory quantities");
  return next;
}

export function stockStatus(inventory: Product["inventory"]): StockStatus {
  if (!inventory?.isEnabled) return "not_tracked";
  if (inventory.stockQuantity === 0) return "out_of_stock";
  if (
    inventory.minimumStock !== null &&
    inventory.stockQuantity <= inventory.minimumStock
  )
    return "low_stock";
  return "in_stock";
}

export function publiclyVisible(
  product: Pick<Product, "deletedAt" | "menu" | "inventory" | "salePrice">,
) {
  return (
    product.deletedAt === null &&
    product.menu?.isEnabled === true &&
    product.menu.isAvailable &&
    product.salePrice !== null &&
    stockStatus(product.inventory) !== "out_of_stock"
  );
}
