// Shared by catalog policy, contracts and persistence.
export const maxTimestampMs = 253402300799999; // End of year 9999 in UTC.
export const textLimits = {
  name: 100,
  subtitle: 150,
  description: 1000,
} as const;
export const mediaTypes = ["image/jpeg", "image/png", "image/webp"] as const;
// Supported installation currencies. Prices always remain in minor units.
export const currencies = ["PYG", "USD"] as const;
export const maxReorderBytes = 128 * 1024;
export const maxMenuEntities = 1500;
export const maxMediaBytes = 2 * 1024 * 1024;
export const maxImageSide = 4096;
export const maxImagePixels = 12_000_000;
export const maxMultipartBytes = maxMediaBytes + 64 * 1024;
export const inventoryUnits = ["unit", "pair", "kg", "g", "l", "ml"] as const;
export type InventoryUnit = (typeof inventoryUnits)[number];
export const stockStatuses = [
  "not_tracked",
  "in_stock",
  "low_stock",
  "out_of_stock",
] as const;
export type StockStatus = (typeof stockStatuses)[number];

export function stockStatus(
  inventory: {
    isEnabled: boolean;
    stockQuantity: number;
    minimumStock: number | null;
  } | null,
): StockStatus {
  if (!inventory?.isEnabled) return "not_tracked";
  if (inventory.stockQuantity === 0) return "out_of_stock";
  if (
    inventory.minimumStock !== null &&
    inventory.stockQuantity <= inventory.minimumStock
  )
    return "low_stock";
  return "in_stock";
}

export function normalizedName(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase()
    .normalize("NFC");
}

export function nullableText(value: string | null) {
  return value?.trim() || null;
}

export const stockScale = 1000;
// Above 2^43 the gap between adjacent JS numbers exceeds one thousandth.
export const maxScaledStock = 2 ** 43 * stockScale;

export function scaleStock(value: number, unit?: InventoryUnit): number | null {
  if (
    !Number.isFinite(value) ||
    value < 0 ||
    value > maxScaledStock / stockScale
  )
    return null;
  // Parse the canonical decimal representation. Multiplying 1.001 by 1000
  // directly would produce 1000.9999999999999.
  const decimal = String(value);
  if (!/^\d+(?:\.\d{1,3})?$/.test(decimal)) return null;
  const [whole, fraction = ""] = decimal.split(".");
  if ((unit === "unit" || unit === "pair") && fraction) return null;
  return Number(whole + fraction.padEnd(3, "0"));
}

export function unscaleStock(scaled: number): number {
  if (!Number.isSafeInteger(scaled) || scaled < 0 || scaled > maxScaledStock)
    throw new RangeError("Invalid scaled stock");
  return scaled / stockScale;
}

export function validQuantities(inventory: {
  unit: InventoryUnit;
  stockQuantity: number;
  minimumStock: number | null;
}) {
  const { unit, stockQuantity, minimumStock } = inventory;
  return (
    inventoryUnits.includes(unit) &&
    scaleStock(stockQuantity, unit) !== null &&
    (minimumStock === null || scaleStock(minimumStock, unit) !== null)
  );
}

export function validPrice(price: number | null) {
  return price === null || (Number.isSafeInteger(price) && price >= 0);
}

export function hasMenuPrice(product: {
  menu: { isEnabled: boolean } | null;
  salePrice: number | null;
}) {
  return !product.menu?.isEnabled || product.salePrice !== null;
}
