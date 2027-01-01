import { catalogId, categoriesPath } from "../../../shared/api/catalog";
import { ApiError, isRecord, type ApiClient } from "../../../shared/api/client";

export interface CategoryDTO {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  version: number;
  createdAt: string;
  lastUpdatedAt: string;
  productCount: number;
}

export type Limit = 10 | 25 | 50;

export interface CategoryListQuery {
  q?: string;
  offset?: number;
  limit?: Limit;
}

function hasFields(
  value: unknown,
  fields: string[],
): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field))
  );
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isLimit(value: unknown): value is Limit {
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

export function validSearch(text: string) {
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

function isTrimmedText(value: unknown, limit: number): value is string {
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

function isCategory(value: unknown): value is CategoryDTO {
  if (
    !hasFields(value, [
      "id",
      "name",
      "description",
      "sortOrder",
      "version",
      "createdAt",
      "lastUpdatedAt",
      "productCount",
    ])
  )
    return false;
  const {
    id,
    name,
    description,
    sortOrder,
    version,
    createdAt,
    lastUpdatedAt,
    productCount,
  } = value;
  if (
    typeof id !== "string" ||
    !catalogId.test(id) ||
    id !== id.toLowerCase() ||
    !isTrimmedText(name, 100) ||
    !validName(name) ||
    (description !== null && !isTrimmedText(description, 1000)) ||
    !isCount(sortOrder) ||
    !isCount(productCount) ||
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

export function decodeCategory(body: unknown) {
  if (hasFields(body, ["data"]) && isCategory(body.data)) return body.data;
}

export function decodeCategories(body: unknown) {
  if (!hasFields(body, ["data", "pagination"])) return;
  const { data, pagination } = body;
  if (
    !Array.isArray(data) ||
    !data.every(isCategory) ||
    !hasFields(pagination, ["offset", "limit", "total"])
  )
    return;
  const { offset, limit, total } = pagination;
  if (isCount(offset) && isLimit(limit) && isCount(total))
    return { data, pagination: { offset, limit, total } };
}

export function categoryListParams(query: CategoryListQuery) {
  if (!isRecord(query)) throw new ApiError("request");
  const { q, offset = 0, limit = 25 } = query;
  if (
    Object.keys(query).some(
      (field) => !["q", "offset", "limit"].includes(field),
    ) ||
    !isCount(offset) ||
    !isLimit(limit) ||
    (q !== undefined && typeof q !== "string")
  )
    throw new ApiError("request");
  const search = q?.trim();
  if (search && !validSearch(search)) throw new ApiError("request");
  return search ? { q: search, offset, limit } : { offset, limit };
}

export function categoryId(id: string) {
  if (typeof id !== "string" || !catalogId.test(id))
    throw new ApiError("request");
  return id.toLowerCase();
}

export async function listCategories(
  request: ApiClient,
  query: CategoryListQuery,
  signal: AbortSignal,
) {
  const params = categoryListParams(query);
  return request(
    categoriesPath,
    { method: "GET", query: params, signal },
    (body) => {
      const page = decodeCategories(body);
      if (
        page?.pagination.offset === params.offset &&
        page.pagination.limit === params.limit
      )
        return page;
    },
  );
}

export async function getCategory(
  request: ApiClient,
  id: string,
  signal: AbortSignal,
) {
  const requestedId = categoryId(id);
  return request(
    categoriesPath + "/" + requestedId,
    { method: "GET", signal },
    (body) => {
      const category = decodeCategory(body);
      if (category?.id === requestedId) return category;
    },
  );
}
