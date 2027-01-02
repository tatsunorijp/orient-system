import type { Category, MenuOrder, Product } from "./models.ts";
import { advance, changeTime, positionStep } from "./category.ts";

export type Position = Pick<
  Category,
  "id" | "sortOrder" | "version" | "lastUpdatedAt"
>;
export type Member = Position &
  Pick<Product, "categoryId"> & { isAvailable: boolean };
export type MenuState = MenuOrder & {
  categories: Position[];
  products: Member[];
};

// The first element identifies the group. The rest are its ordered members.
export type Group = [string | null, ...string[]];
export type RequestedOrder = {
  expectedOrderVersion: number;
  categories: Group[];
};

function sequence(
  rows: Position[],
  ids: string[],
  changes: Map<string, number>,
) {
  if (rows.length !== ids.length) return false;
  if (rows.every((row, i) => row.id === ids[i])) return true;
  const current = new Map(rows.map((row) => [row.id, row]));
  for (const [index, id] of ids.entries()) {
    const row = current.get(id);
    if (!row) return false;
    current.delete(id);
    const position = (index + 1) * positionStep;
    if (row.sortOrder !== position) changes.set(id, position);
  }
  return true;
}

// Both input sequences from storage are ordered by position and ID within
// their group. Sparse positions and ties in an unchanged sequence survive.
export function planOrder(
  state: MenuState,
  request: RequestedOrder,
  now: number,
) {
  if (state.orderVersion !== request.expectedOrderVersion)
    return "VERSION_CONFLICT";
  const groups = new Map<string | null, Member[]>(
    state.categories.map((c) => [c.id, []]),
  );
  for (const product of state.products) {
    if (product.categoryId === null && !groups.has(null)) groups.set(null, []);
    const group = groups.get(product.categoryId);
    if (!group) throw new RangeError("Invalid menu reference");
    group.push(product);
  }
  const categories = new Map<string, number>(),
    products = new Map<string, number>();
  const ids: string[] = [];
  for (const [id, ...members] of request.categories) {
    const group = groups.get(id);
    if (!group || !sequence(group, members, products))
      return "CATALOG_CONFLICT";
    groups.delete(id);
    if (id !== null) ids.push(id);
  }
  if (groups.size || !sequence(state.categories, ids, categories))
    return "CATALOG_CONFLICT";
  if (!categories.size && !products.size) return state;

  let latest = state.lastUpdatedAt.getTime();
  function includeTimes(rows: Position[], changes: Map<string, number>) {
    for (const row of rows)
      if (changes.has(row.id))
        latest = Math.max(latest, row.lastUpdatedAt.getTime());
  }
  includeTimes(state.categories, categories);
  includeTimes(state.products, products);
  const lastUpdatedAt = changeTime(now, latest);
  function apply<T extends Position>(
    rows: T[],
    changes: Map<string, number>,
  ): T[] {
    return rows.map((row) => {
      const sortOrder = changes.get(row.id);
      return sortOrder === undefined
        ? row
        : {
            ...row,
            sortOrder,
            version: advance(row.version),
            lastUpdatedAt,
          };
    });
  }
  return {
    orderVersion: advance(state.orderVersion),
    lastUpdatedAt,
    categories: apply(state.categories, categories),
    products: apply(state.products, products),
  };
}
