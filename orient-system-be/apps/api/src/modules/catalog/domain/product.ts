import {
  hasMenuPrice,
  validPrice,
  validQuantities,
  stockStatus,
} from "../../../../../../packages/catalog/values.ts";
import type {
  InventoryConfiguration,
  MenuConfiguration,
  Product,
} from "./models.ts";

export { stockStatus };

type CatalogFailure =
  | "MENU_REMOVAL_FORBIDDEN"
  | "INVENTORY_REMOVAL_FORBIDDEN"
  | "INCOMPLETE_MENU"
  | "INCOMPLETE_INVENTORY"
  | "INVALID_PURCHASE_PRICE"
  | "INVALID_SALE_PRICE"
  | "SALE_PRICE_REQUIRED"
  | "INVALID_STOCK_QUANTITIES"
  | "UNIT_CHANGE_QUANTITIES_REQUIRED"
  | "UNIT_CHANGE_PURCHASE_PRICE_REQUIRED";

export class CatalogError extends Error {
  readonly code: CatalogFailure;
  constructor(code: CatalogFailure) {
    super(code);
    this.code = code;
  }
}

type Configuration = Pick<
  Product,
  "menu" | "inventory" | "purchasePrice" | "salePrice"
>;
export type ConfigurationChanges = Partial<
  Pick<Configuration, "purchasePrice" | "salePrice">
> & {
  menu?: Partial<MenuConfiguration> | null;
  inventory?: Partial<InventoryConfiguration> | null;
};

function mergeMenu(
  current: Configuration["menu"],
  change: ConfigurationChanges["menu"],
) {
  if (change === undefined) return current;
  if (change === null) {
    if (current) throw new CatalogError("MENU_REMOVAL_FORBIDDEN");
    return null;
  }
  const isEnabled = change.isEnabled ?? current?.isEnabled;
  if (isEnabled === undefined) throw new CatalogError("INCOMPLETE_MENU");
  return {
    isEnabled,
    isAvailable: change.isAvailable ?? current?.isAvailable ?? true,
  };
}

function mergeInventory(current: Configuration, change: ConfigurationChanges) {
  const previous = current.inventory;
  const patch = change.inventory;
  if (patch === undefined) return previous;
  if (patch === null) {
    if (previous) throw new CatalogError("INVENTORY_REMOVAL_FORBIDDEN");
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
    throw new CatalogError("INCOMPLETE_INVENTORY");
  if (previous && unit !== previous.unit) {
    if (patch.stockQuantity === undefined || patch.minimumStock === undefined)
      throw new CatalogError("UNIT_CHANGE_QUANTITIES_REQUIRED");
    if (current.purchasePrice !== null && change.purchasePrice === undefined)
      throw new CatalogError("UNIT_CHANGE_PURCHASE_PRICE_REQUIRED");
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
  change: ConfigurationChanges,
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
  if (!validPrice(next.purchasePrice))
    throw new CatalogError("INVALID_PURCHASE_PRICE");
  if (!validPrice(next.salePrice)) throw new CatalogError("INVALID_SALE_PRICE");
  if (!hasMenuPrice(next)) throw new CatalogError("SALE_PRICE_REQUIRED");
  if (next.inventory && !validQuantities(next.inventory))
    throw new CatalogError("INVALID_STOCK_QUANTITIES");
  return next;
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
