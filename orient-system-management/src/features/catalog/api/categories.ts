import { categoriesPath } from "../../../shared/api/catalog";
import { ApiError, isRecord, type ApiClient } from "../../../shared/api/client";
import {
  itemId,
  hasCatalogFields,
  hasFields,
  isCount,
  isLimit,
  validCategorySearch,
  type CatalogItem,
  type ListQuery,
} from "./fields";

export interface CategoryDTO extends CatalogItem {
  productCount: number;
}
export function isCategory(value: unknown): value is CategoryDTO {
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
  return hasCatalogFields(value) && isCount(value.productCount);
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

export function categoryListParams(query: ListQuery) {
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
  if (search && !validCategorySearch(search)) throw new ApiError("request");
  return search ? { q: search, offset, limit } : { offset, limit };
}

export async function listCategories(
  request: ApiClient,
  query: ListQuery,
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
  const requestedId = itemId(id);
  return request(
    categoriesPath + "/" + requestedId,
    { method: "GET", signal },
    (body) => {
      const category = decodeCategory(body);
      if (category?.id === requestedId) return category;
    },
  );
}

// Offsets cannot provide snapshot isolation. Reject detectable drift instead
// of exposing a truncated picker, including duplicates straddling two pages.
export async function categoryOptions(api: ApiClient, signal: AbortSignal) {
  const rows = new Map<string, string>();
  let expected: number | undefined;
  for (let offset = 0; offset < 5000; offset += 50) {
    signal.throwIfAborted();
    const {
      data,
      pagination: { total },
    } = await listCategories(api, { offset, limit: 50 }, signal);
    expected ??= total;
    if (
      total !== expected ||
      total > 5000 ||
      data.length !== Math.min(50, total - offset)
    )
      throw new ApiError("response");
    for (const { id, name } of data) {
      if (rows.has(id)) throw new ApiError("response");
      rows.set(id, name);
    }
    if (rows.size === total)
      return Array.from(rows, ([value, label]) => ({ value, label }));
  }
  throw new ApiError("response");
}
