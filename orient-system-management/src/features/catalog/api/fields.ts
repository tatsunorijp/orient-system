import { catalogId } from "../../../shared/api/catalog";
import { ApiError, isRecord } from "../../../shared/api/client";

export interface CatalogItem {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  version: number;
  createdAt: string;
  lastUpdatedAt: string;
}

export type Limit = 10 | 25 | 50;

export interface ListQuery {
  q?: string;
  offset?: number;
  limit?: Limit;
}

export function hasFields(
  value: unknown,
  fields: string[],
): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field))
  );
}

export function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isLimit(value: unknown): value is Limit {
  return value === 10 || value === 25 || value === 50;
}

export function normalizedName(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase()
    .normalize("NFC");
}

// In Unicode mode a valid surrogate pair is a single scalar, never Cs.
export function validText(text: string, limit: number) {
  return text.length <= limit && !/\p{Cs}/u.test(text);
}

export function validCategorySearch(text: string) {
  const trimmed = text.trim();
  return !trimmed || (validText(trimmed, 1000) && !!normalizedName(trimmed));
}

export function validName(text: string) {
  return (
    validText(text, 100) &&
    !/[\p{Cc}\u2028\u2029]/u.test(text) &&
    !!normalizedName(text)
  );
}

export function isTrimmedText(value: unknown, limit: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    validText(value, limit) &&
    value === value.trim()
  );
}

function isTimestamp(value: unknown): value is string {
  // UTC seconds are required. Extra fractional digits must preserve milliseconds.
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3}0*)?Z$/.test(value)
  )
    return false;
  const date = new Date(value);
  // Four-digit years cap the range at 9999. Check for calendar rollover.
  return (
    date.getTime() >= 0 &&
    date.toISOString().slice(0, 19) === value.slice(0, 19)
  );
}

export function canonicalId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    catalogId.test(value) &&
    value === value.toLowerCase()
  );
}
export function itemId(id: string) {
  if (typeof id !== "string" || !catalogId.test(id))
    throw new ApiError("request");
  return id.toLowerCase();
}

export function hasCatalogFields(value: Record<string, unknown>) {
  const {
    id,
    name,
    description,
    sortOrder,
    version,
    createdAt,
    lastUpdatedAt,
  } = value;
  if (
    !canonicalId(id) ||
    !isTrimmedText(name, 100) ||
    !validName(name) ||
    (description !== null && !isTrimmedText(description, 1000)) ||
    !isCount(sortOrder) ||
    !isCount(version) ||
    version === 0 ||
    !isTimestamp(createdAt) ||
    !isTimestamp(lastUpdatedAt)
  )
    return false;
  const created = Date.parse(createdAt);
  const updated = Date.parse(lastUpdatedAt);
  return version === 1 ? updated === created : updated >= created;
}
