import { productsPath, isMediaKey } from "../../../shared/api/catalog";
import { ApiError, type ApiClient } from "../../../shared/api/client";
import {
  canonicalId,
  itemId,
  hasCatalogFields,
  hasFields,
  isCount,
  isLimit,
  isTrimmedText,
  validName,
  type ListQuery,
  type CatalogItem,
} from "./fields";

export const units = ["unit", "pair", "kg", "g", "l", "ml"] as const;
export type Unit = (typeof units)[number];
export type Menu = { isEnabled: boolean; isAvailable: boolean };
export type Inventory = {
  isEnabled: boolean;
  unit: Unit;
  stockQuantity: number;
  minimumStock: number | null;
};
export const statuses = [
  "menu",
  "not_menu",
  "low_stock",
  "out_of_stock",
] as const;
export type Status = (typeof statuses)[number];
export interface ProductQuery extends ListQuery {
  categoryId?: string;
  status?: Status;
}
export interface ProductDTO extends CatalogItem {
  subtitle: string | null;
  categoryId: string | null;
  categoryName: string | null;
  purchasePrice: number | null;
  salePrice: number | null;
  imageKey: string | null;
  imageUrl: string | null;
  menu: Menu | null;
  inventory: Inventory | null;
  stockStatus: ReturnType<typeof stockStatus>;
}
export function stockStatus(inventory: Inventory | null) {
  if (!inventory?.isEnabled) return "not_tracked";
  if (inventory.stockQuantity === 0) return "out_of_stock";
  if (
    inventory.minimumStock !== null &&
    inventory.stockQuantity <= inventory.minimumStock
  )
    return "low_stock";
  return "in_stock";
}

// Parse the decimal before converting to the JSON number. Never round a
// fourth fractional digit or multiply a floating point quantity by 1000.
export function quantity(text: string, unit: Unit) {
  const decimal = text.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,3})?$/.test(decimal)) return;
  const [whole, fraction = ""] = decimal.split(".");
  if ((unit === "unit" || unit === "pair") && fraction) return;
  const scaled = Number(whole + fraction.padEnd(3, "0"));
  if (scaled <= 8_796_093_022_208_000) return scaled / 1000;
}
export function validSubtitle(value: string) {
  return value.length <= 150 && !/[\p{Cs}\p{Cc}\u2028\u2029]/u.test(value);
}
function isQuantity(value: unknown, unit: Unit) {
  return typeof value === "number" && quantity(String(value), unit) === value;
}
export function isUnit(unit: unknown): unit is Unit {
  return units.some((u) => u === unit);
}
function isInventory(value: unknown): value is Inventory {
  return (
    hasFields(value, ["unit", "isEnabled", "stockQuantity", "minimumStock"]) &&
    typeof value.isEnabled === "boolean" &&
    isUnit(value.unit) &&
    isQuantity(value.stockQuantity, value.unit) &&
    (value.minimumStock === null || isQuantity(value.minimumStock, value.unit))
  );
}
export function mediaUrl(origin: string, key: string) {
  return origin + "/api/v1/public/media/" + key;
}
export function isProduct(p: unknown, origin: string): p is ProductDTO {
  if (
    !hasFields(p, [
      "id",
      "name",
      "subtitle",
      "description",
      "categoryId",
      "categoryName",
      "purchasePrice",
      "salePrice",
      "imageKey",
      "imageUrl",
      "menu",
      "inventory",
      "stockStatus",
      "version",
      "sortOrder",
      "createdAt",
      "lastUpdatedAt",
    ])
  )
    return false;
  const {
    subtitle,
    categoryId,
    categoryName,
    purchasePrice,
    salePrice,
    imageKey,
    imageUrl,
    menu,
    inventory,
    stockStatus: status,
  } = p;
  return (
    hasCatalogFields(p) &&
    (subtitle === null ||
      (isTrimmedText(subtitle, 150) && validSubtitle(subtitle))) &&
    (categoryId === null
      ? categoryName === null
      : canonicalId(categoryId) &&
        isTrimmedText(categoryName, 100) &&
        validName(categoryName)) &&
    (purchasePrice === null || isCount(purchasePrice)) &&
    (salePrice === null || isCount(salePrice)) &&
    (imageKey === null
      ? imageUrl === null
      : isMediaKey(imageKey) && imageUrl === mediaUrl(origin, imageKey)) &&
    (menu === null ||
      (hasFields(menu, ["isEnabled", "isAvailable"]) &&
        typeof menu.isEnabled === "boolean" &&
        typeof menu.isAvailable === "boolean" &&
        (!menu.isEnabled || salePrice !== null))) &&
    (inventory === null || isInventory(inventory)) &&
    status === stockStatus(inventory)
  );
}
export function decodeProduct(body: unknown, origin: string) {
  if (hasFields(body, ["data"]) && isProduct(body.data, origin))
    return body.data;
}
export function productParams(filters: ProductQuery) {
  if (
    typeof filters !== "object" ||
    filters === null ||
    Array.isArray(filters) ||
    Object.keys(filters).some(
      (key) => !["q", "categoryId", "status", "offset", "limit"].includes(key),
    )
  )
    throw new ApiError("request");
  const { q, categoryId: id, status, offset = 0, limit = 25 } = filters;
  if (
    !isCount(offset) ||
    !isLimit(limit) ||
    (q !== undefined &&
      (typeof q !== "string" || (q.trim() && !validName(q.trim())))) ||
    (status !== undefined && !statuses.some((value) => value === status))
  )
    throw new ApiError("request");
  return {
    offset,
    limit,
    ...(q?.trim() ? { q: q.trim() } : {}),
    ...(id !== undefined
      ? { categoryId: id === "uncategorized" ? id : itemId(id) }
      : {}),
    ...(status ? { status } : {}),
  };
}
export function listProducts(
  api: ApiClient,
  filters: ProductQuery,
  signal: AbortSignal,
) {
  const query = productParams(filters);
  return api(productsPath, { method: "GET", query, signal }, (body) => {
    if (
      !hasFields(body, ["data", "pagination"]) ||
      !hasFields(body.pagination, ["offset", "limit", "total"])
    )
      return;
    const {
      data,
      pagination: { offset, limit, total },
    } = body;
    if (
      isCount(offset) &&
      isLimit(limit) &&
      offset === query.offset &&
      limit === query.limit &&
      isCount(total) &&
      Array.isArray(data) &&
      data.every((item): item is ProductDTO =>
        isProduct(item, api.apiBaseUrl),
      ) &&
      data.length === Math.min(limit, Math.max(0, total - offset)) &&
      new Set(data.map((item) => item.id)).size === data.length
    )
      return { data, pagination: { offset, limit, total } };
  });
}
export function getProduct(api: ApiClient, id: string, signal: AbortSignal) {
  const target = itemId(id);
  return api(productsPath + "/" + target, { method: "GET", signal }, (body) => {
    const product = decodeProduct(body, api.apiBaseUrl);
    if (product?.id === target) return product;
  });
}
