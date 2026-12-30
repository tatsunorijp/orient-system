import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useApiClient } from "../../../shared/api/context";
import { ApiError, type ApiClient } from "../../../shared/api/client";
import { privateQuery } from "../../auth";
import {
  getCategory,
  listCategories,
  type CategoryListQuery,
  type Limit,
} from "../api/categories";
import { catalogKeys } from "./keys";

export function categoryList(
  client: QueryClient,
  api: ApiClient,
  filters: CategoryListQuery,
) {
  const key = catalogKeys.categoryList(filters);
  return privateQuery(client, key, (signal) =>
    listCategories(api, key[3], signal),
  );
}

export function categoryDetail(
  client: QueryClient,
  api: ApiClient,
  id: string,
) {
  const key = catalogKeys.categoryDetail(id);
  return privateQuery(client, key, (signal) =>
    getCategory(api, key[3], signal),
  );
}

export function useDetail(id: string) {
  const client = useQueryClient();
  const options = categoryDetail(client, useApiClient(), id);
  const query = useQuery({
    ...options,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const { error } = query;
  const settled = query.isFetchedAfterMount && query.fetchStatus === "idle";
  const missing =
    settled &&
    error instanceof ApiError &&
    error.format === "application" &&
    error.status === 404 &&
    error.code === "NOT_FOUND";
  return {
    query,
    missing,
    current: settled && query.isSuccess ? query.data : undefined,
    // Query notifications may be batched after a subsequent read has started.
    stillCurrent() {
      const state = client.getQueryState(options.queryKey);
      return (
        settled &&
        state?.fetchStatus === "idle" &&
        (missing || !state.isInvalidated) &&
        state.data === query.data &&
        state.error === error
      );
    },
  };
}

export function pageOffset(page: number, limit: Limit) {
  const offset = (page - 1) * limit;
  if (
    !Number.isSafeInteger(page) ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    throw new ApiError("request");
  return offset;
}

export function useCategoryList(initialSearch = "", enabled = true) {
  const [filters, setFilters] = useState<{
    q: string;
    page: number;
    limit: Limit;
  }>({ q: initialSearch, page: 1, limit: 25 });
  const { q, page, limit } = filters;
  const offset = pageOffset(page, limit);
  const client = useQueryClient();
  const options = categoryList(client, useApiClient(), { q, limit, offset });
  const search = useCallback((value: string) => {
    setFilters((previous) => ({ ...previous, q: value, page: 1 }));
  }, []);
  const query = useQuery({
    ...options,
    staleTime: 0,
    refetchOnMount: "always",
    enabled,
    // Preserve pagination controls and focus, never rows from another page.
    placeholderData: (previous) =>
      previous && { data: [], pagination: previous.pagination },
  });
  const total = query.data?.pagination.total;
  const last = Math.max(1, Math.ceil((total ?? 0) / limit));
  const current =
    query.isFetchedAfterMount &&
    query.isSuccess &&
    !query.isPlaceholderData &&
    query.fetchStatus === "idle";
  // Only descend to a smaller page after a settled response for this key.
  if (current && page > last) setFilters({ ...filters, page: last });
  return {
    query,
    q,
    current,
    rows: query.isPlaceholderData ? undefined : query.data?.data,
    search,
    stillCurrent() {
      const state = client.getQueryState(options.queryKey);
      return (
        current &&
        state?.fetchStatus === "idle" &&
        !state.isInvalidated &&
        state.status === "success" &&
        state.data === query.data
      );
    },
    pagination:
      total === undefined
        ? undefined
        : {
            page,
            pageSize: limit,
            totalItems: total,
            pageSizes: [10, 25, 50],
            onPageChange: (page: number) => setFilters({ ...filters, page }),
            onPageSizeChange(size: number) {
              if (size === 10 || size === 25 || size === 50)
                setFilters({ ...filters, limit: size, page: 1 });
            },
          },
  };
}
