import { maxTimestampMs } from "../../../../../../packages/catalog/values.ts";
import type { Category } from "./models.ts";

export type CountedCategory = Category & { productCount: number };
export type CategoryFields = Pick<Category, "name" | "description">;
export const positionStep = 100;

export function advance(value: number, amount = 1) {
  const next = value + amount;
  if (!Number.isSafeInteger(next)) throw new RangeError("Catalog overflow");
  return next;
}

export function changeTime(now: number, ...previous: number[]) {
  const time = Math.max(now, ...previous);
  if (!Number.isSafeInteger(time) || time < 0 || time > maxTimestampMs)
    throw new RangeError("Invalid catalog clock");
  return new Date(time);
}

export function newCategory(
  id: string,
  { name, description }: CategoryFields,
  tail: number,
  time: Date,
): CountedCategory {
  return {
    id,
    name,
    description,
    sortOrder: advance(tail, positionStep),
    version: 1,
    createdAt: time,
    lastUpdatedAt: time,
    deletedAt: null,
    productCount: 0,
  };
}

export function editCategory(
  current: CountedCategory,
  patch: Partial<CategoryFields>,
  now: number,
) {
  const name = patch.name ?? current.name;
  const description =
    patch.description === undefined ? current.description : patch.description;
  if (name === current.name && description === current.description)
    return current;
  return {
    ...current,
    name,
    description,
    version: advance(current.version),
    lastUpdatedAt: changeTime(now, current.lastUpdatedAt.getTime()),
  };
}
