import {
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useApiClient } from "../../../shared/api/context";
import { ApiError, type ApiClient } from "../../../shared/api/client";
import { privateQuery } from "../../auth";
import {
  categoryOptions,
  type CategoryDTO,
  getCategory,
  listCategories,
} from "../api/categories";
import {
  validCategorySearch,
  validName,
  type ListQuery,
  type Limit,
} from "../api/fields";
import {
  getProduct,
  listProducts,
  type ProductQuery,
  type ProductDTO,
} from "../api/products";
import { withRequestTimeout } from "../../../shared/api/transport";

import { getMenu } from "../api/menu";
import { catalogKeys } from "./keys";

export function categoryList(
  client: QueryClient,
  api: ApiClient,
  filters: ListQuery,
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

export function productDetail(client: QueryClient, api: ApiClient, id: string) {
  const key = catalogKeys.productDetail(id);
  return privateQuery(client, key, (signal) => getProduct(api, key[3], signal));
}
export function productList(
  client: QueryClient,
  api: ApiClient,
  filters: ProductQuery,
) {
  const key = catalogKeys.productList(filters);
  return privateQuery(client, key, (signal) =>
    listProducts(api, key[3], signal),
  );
}
export function menuSnapshot(client: QueryClient, api: ApiClient) {
  return privateQuery(client, catalogKeys.menu, (signal) =>
    getMenu(api, signal),
  );
}

export function useMenu(active: boolean) {
  const client = useQueryClient();
  const options = menuSnapshot(client, useApiClient());
  const query = useQuery({
    ...options,
    enabled: active,
    subscribed: active,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const invalidated = useInvalidated(
    client,
    active ? options.queryKey : undefined,
  );
  const current =
    active &&
    query.isFetchedAfterMount &&
    query.isSuccess &&
    !invalidated &&
    query.fetchStatus === "idle"
      ? query.data
      : undefined;
  return {
    query,
    current,
    key: options.queryKey,
    visible: active,
    stillCurrent() {
      const state = client.getQueryState(options.queryKey);
      return (
        !!current &&
        state?.status === "success" &&
        state.fetchStatus === "idle" &&
        !state.isInvalidated &&
        state.data === current
      );
    },
  };
}

export function useOptions(active: boolean) {
  const client = useQueryClient(),
    api = useApiClient();
  const options = privateQuery(client, catalogKeys.options, (signal) =>
    withRequestTimeout(signal, (s) => categoryOptions(api, s), 30000),
  );
  const query = useQuery({
    ...options,
    enabled: active,
    subscribed: active,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const invalidated = useInvalidated(
    client,
    active ? options.queryKey : undefined,
  );
  return {
    query,
    choices: query.data ?? [],
    current:
      active && !invalidated && query.isSuccess && query.fetchStatus === "idle"
        ? query.data
        : undefined,
  };
}

// At staleTime zero the observer's isStale flag is always true. Observe
// explicit invalidation separately, including invalidation without a fetch.
function useInvalidated(client: QueryClient, key?: QueryKey) {
  const cache = client.getQueryCache();
  const query = key && cache.find({ queryKey: key, exact: true });
  return useSyncExternalStore(
    useCallback(
      (notify: () => void) =>
        cache.subscribe((event) => {
          if (event.type === "updated" && event.query === query) notify();
        }),
      [cache, query],
    ),
    () => query?.state.isInvalidated === true,
  );
}

export function useDetail<T>(
  load: (
    client: QueryClient,
    api: ApiClient,
    id: string,
  ) => ReturnType<typeof privateQuery<T>>,
  id?: string,
) {
  const client = useQueryClient();
  const api = useApiClient();
  const options = id ? load(client, api, id) : undefined;
  // Remove the observer between edits, even when the next ID is identical.
  const queries = options
    ? [
        {
          ...options,
          staleTime: 0,
          refetchOnMount: "always" as const,
        },
      ]
    : [];
  const [query] = useQueries({ queries });
  const invalidated = useInvalidated(client, options?.queryKey);
  if (!query || !options) return;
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
    current:
      settled && query.isSuccess && !invalidated ? query.data : undefined,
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

type Page<T> = {
  data: T[];
  pagination: { offset: number; limit: Limit; total: number };
};
export function useCategoryList(active: boolean) {
  return useList<CategoryDTO>(active, categoryList, validCategorySearch);
}
export function useProductList(active: boolean) {
  return useList<ProductDTO>(
    active,
    productList,
    (text) => !text.trim() || validName(text.trim()),
  );
}
function useList<T>(
  active: boolean,
  load: (
    client: QueryClient,
    api: ApiClient,
    filters: ProductQuery,
  ) => ReturnType<typeof privateQuery<Page<T>>>,
  validate: (text: string) => boolean,
) {
  const [input, setInput] = useState("");
  const invalid = !validate(input);
  const enabled = active && !invalid;
  const [filters, setFilters] = useState<
    Pick<ProductQuery, "categoryId" | "status"> & {
      q: string;
      page: number;
      limit: Limit;
    }
  >({ q: "", page: 1, limit: 25 });
  const { q, limit } = filters;
  const { page, ...params } = filters;
  const offset = pageOffset(page, limit);
  const client = useQueryClient();

  const options = load(client, useApiClient(), { ...params, offset });
  const search = useCallback((value: string) => {
    setFilters((previous) => ({ ...previous, q: value, page: 1 }));
  }, []);
  const trimmed = input.trim();
  useEffect(() => {
    if (!enabled || !trimmed || trimmed === q) return;
    const timer = window.setTimeout(() => search(trimmed), 500);
    return () => window.clearTimeout(timer);
  }, [trimmed, enabled, q, search]);
  const query = useQuery({
    ...options,
    staleTime: 0,
    refetchOnMount: "always",
    enabled,
    subscribed: active,
    // Preserve pagination controls and focus, never rows from another page.
    placeholderData: (previous) =>
      previous && { data: [], pagination: previous.pagination },
  });
  const invalidated = useInvalidated(
    client,
    active ? options.queryKey : undefined,
  );
  const total = query.data?.pagination.total;
  const last = Math.max(1, Math.ceil((total ?? 0) / limit));
  const current =
    enabled &&
    !invalidated &&
    query.isFetchedAfterMount &&
    query.isSuccess &&
    !query.isPlaceholderData &&
    query.fetchStatus === "idle";
  // Only descend to a smaller page after a settled response for this key.
  if (current && page > last) setFilters({ ...filters, page: last });
  return {
    query,
    key: options.queryKey,
    filters,
    filter(next: Pick<ProductQuery, "categoryId" | "status">) {
      setFilters((previous) => ({ ...previous, ...next, page: 1 }));
    },
    q,
    current,
    rows: query.isPlaceholderData ? undefined : query.data?.data,
    input,
    invalid,
    visible: enabled && trimmed === q,
    changeSearch(value: string) {
      setInput(value);
      if (!value.trim()) search("");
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
