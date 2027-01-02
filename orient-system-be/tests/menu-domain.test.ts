import { expect, test } from "vitest";
import { maxTimestampMs } from "../packages/catalog/values.ts";
import {
  planOrder,
  type MenuState,
  type RequestedOrder,
} from "../apps/api/src/modules/catalog/domain/menu.ts";

const position = (id: string, sortOrder: number) => ({
  id,
  sortOrder,
  version: 3,
  lastUpdatedAt: new Date(80),
});
const state: MenuState = {
  orderVersion: 5,
  lastUpdatedAt: new Date(100),
  categories: [position("a", 1), position("b", 1), position("c", 300)],
  products: [
    { ...position("x", 10), categoryId: "a", isAvailable: false },
    { ...position("y", 10), categoryId: "a", isAvailable: true },
  ],
};
const order: RequestedOrder = {
  expectedOrderVersion: 5,
  categories: [["a", "x", "y"], ["b"], ["c"]],
};
test("MENU-06/07 planner compares logical sequences and preserves unchanged positions", () => {
  const initial = structuredClone(state);
  expect(planOrder(state, order, 120)).toBe(state);
  const changed = planOrder(
    state,
    { ...order, categories: [["b"], ["a", "x", "y"], ["c"]] },
    90,
  );
  expect(changed).toEqual({
    ...state,
    orderVersion: 6,
    categories: [
      {
        ...state.categories[0],
        sortOrder: 200,
        lastUpdatedAt: new Date(100),
        version: 4,
      },
      {
        ...state.categories[1],
        sortOrder: 100,
        lastUpdatedAt: new Date(100),
        version: 4,
      },
      state.categories[2],
    ],
  });
  expect(state).toEqual(initial);
});
test("MENU-05/09 membership, revision and arithmetic failures never produce a partial plan", () => {
  expect(planOrder(state, { ...order, expectedOrderVersion: 4 }, 120)).toBe(
    "VERSION_CONFLICT",
  );
  for (const categories of [
    [["a", "y", "x"], ["b"]],
    [["a", "x", "x"], ["b"], ["c"]],
    [["a", "x", "y"], ["b"], ["b"]],
  ] as RequestedOrder["categories"][])
    expect(planOrder(state, { ...order, categories }, 120)).toBe(
      "CATALOG_CONFLICT",
    );
  const change: RequestedOrder = {
    ...order,
    categories: [["a", "y", "x"], ["b"], ["c"]],
  };
  for (const time of [NaN, 123.4, maxTimestampMs + 1])
    expect(() => planOrder(state, change, time)).toThrow(RangeError);
  expect(() => planOrder({ ...state, categories: [] }, change, 120)).toThrow(
    RangeError,
  );
});
