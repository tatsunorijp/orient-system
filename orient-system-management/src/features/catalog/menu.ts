import type { MenuOrder } from "../../shared/api/catalog";
import type { MenuSnapshot } from "./api/menu";
import { normalizedName } from "./api/fields";
import type { ProductDTO } from "./api/products";
import { productCopy } from "./productCopy";

export type Group = {
  readonly id: string | null;
  readonly name: string;
  readonly rows: readonly ProductDTO[];
};
export type Move = { group?: string | null; id: string; to: number };

export function groupMenu(menu: MenuSnapshot): readonly Group[] {
  const rows = new Map<string | null, ProductDTO[]>();
  for (const row of menu.products) {
    const group = rows.get(row.categoryId);
    if (group) group.push(row);
    else rows.set(row.categoryId, [row]);
  }
  const groups: Group[] = menu.categories.map(({ id, name }) => ({
    id,
    name,
    rows: rows.get(id) ?? [],
  }));
  const other = rows.get(null);
  if (other)
    groups.push({ id: null, name: productCopy.uncategorized, rows: other });
  return groups;
}

// Derive duplicate labels from the full snapshot so filtering and moving a
// row never change which product its controls identify.
export function menuNames(groups: readonly Group[]) {
  const counts = new Map<string, number>();
  const names = new Map<string, string>();
  for (const { rows } of groups) {
    for (const row of rows) {
      const key = normalizedName(row.name);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  for (const group of groups) {
    group.rows.forEach((row, index) => {
      if (counts.get(normalizedName(row.name)) === 1) return;
      names.set(
        row.id,
        [
          row.name,
          row.subtitle,
          group.name,
          productCopy.product + " " + (index + 1),
        ]
          .filter(Boolean)
          .join(", "),
      );
    });
  }
  return names;
}

export type MenuFilters = { category: string; status: string; q: string };
export function visibleGroups(
  groups: readonly Group[],
  { category, status, q }: MenuFilters,
) {
  const search = normalizedName(q);
  return groups.flatMap((group) => {
    if (category && category !== (group.id ?? "uncategorized")) return [];
    const rows = group.rows.filter(
      (row) =>
        (!search || normalizedName(row.name).includes(search)) &&
        (!status ||
          (status === "out_of_stock"
            ? row.stockStatus === status
            : row.menu?.isAvailable === (status === "available"))),
    );
    return !category && (search || status) && !rows.length
      ? []
      : [{ ...group, rows, count: group.rows.length }];
  });
}

export function orderFor(
  expectedOrderVersion: number,
  groups: readonly Group[],
): MenuOrder {
  const categories = groups.map((group) =>
    Object.freeze({
      categoryId: group.id,
      productIds: Object.freeze(group.rows.map((row) => row.id)),
    }),
  );
  return Object.freeze({
    expectedOrderVersion,
    categories: Object.freeze(categories),
  });
}
export function sameOrder(a: MenuOrder, b: MenuOrder) {
  return (
    a.expectedOrderVersion === b.expectedOrderVersion &&
    a.categories.length === b.categories.length &&
    a.categories.every(({ categoryId, productIds }, i) => {
      const target = b.categories[i];
      return (
        target?.categoryId === categoryId &&
        productIds.length === target.productIds.length &&
        productIds.every((id, j) => id === target.productIds[j])
      );
    })
  );
}
// The transport checks uniqueness and shape. Only the feature knows which
// groups and members were present when this draft was opened.
export function preservesMembership(original: MenuOrder, proposed: MenuOrder) {
  if (
    original.expectedOrderVersion !== proposed.expectedOrderVersion ||
    original.categories.length !== proposed.categories.length
  )
    return false;
  const remaining = new Map(
    original.categories.map((group) => [
      group.categoryId,
      new Set(group.productIds),
    ]),
  );
  for (const group of proposed.categories) {
    const ids = remaining.get(group.categoryId);
    if (
      !ids ||
      ids.size !== group.productIds.length ||
      !group.productIds.every((id) => ids.delete(id))
    )
      return false;
    remaining.delete(group.categoryId);
  }
  return !remaining.size;
}
function moved<T extends { id: string | null }>(
  items: readonly T[],
  { id, to }: Move,
) {
  const from = items.findIndex((item) => item.id === id);
  if (
    from < 0 ||
    !Number.isInteger(to) ||
    to < 0 ||
    to >= items.length ||
    from === to ||
    items[to]?.id === null
  )
    return items;
  const copy = items.slice();
  copy.splice(to, 0, ...copy.splice(from, 1));
  return copy;
}
export function moveItem(groups: readonly Group[], move: Move) {
  if (move.group === undefined) return moved(groups, move);
  return groups.map((group) =>
    group.id === move.group
      ? { ...group, rows: moved(group.rows, move) }
      : group,
  );
}
