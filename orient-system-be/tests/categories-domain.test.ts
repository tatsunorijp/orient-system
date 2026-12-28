import { expect, test } from "vitest";
import {
  advance,
  changeTime,
  editCategory,
  newCategory,
  positionStep,
} from "../apps/api/src/modules/catalog/domain/category.ts";
import { maxTimestampMs } from "../packages/catalog/values.ts";

const fields = { name: "Café", description: "Hot drinks" };
const create = (tail = 0) => newCategory("id", fields, tail, new Date(100));
const max = Number.MAX_SAFE_INTEGER;

test("creation starts at 100 or appends to the active tail with one timestamp", () => {
  const row = create();
  expect(row).toEqual({
    id: "id",
    ...fields,
    sortOrder: 100,
    version: 1,
    productCount: 0,
    createdAt: new Date(100),
    lastUpdatedAt: new Date(100),
    deletedAt: null,
  });
  expect(create(275).sortOrder).toBe(375);
});

test("display changes preserve omitted fields, count, creation and position", () => {
  const row = { ...create(300), productCount: 8 };
  const renamed = editCategory(row, { name: "Cafe" }, 200);
  expect(renamed).toEqual({
    ...row,
    name: "Cafe",
    version: 2,
    lastUpdatedAt: new Date(200),
  });
  const described = editCategory(renamed, { description: "Cold drinks" }, 201);
  expect(described).toEqual({
    ...renamed,
    description: "Cold drinks",
    version: 3,
    lastUpdatedAt: new Date(201),
  });
  expect(
    editCategory(described, { name: "Tea", description: null }, 201),
  ).toEqual({
    ...described,
    name: "Tea",
    description: null,
    version: 4,
  });
});

test("equal values return the original row even at the version ceiling", () => {
  const row = { ...create(), version: max };
  expect(editCategory(row, { ...fields }, 500)).toBe(row);
  expect(editCategory(row, { name: row.name }, 500)).toBe(row);
  expect(() => editCategory(row, { description: null }, 500)).toThrow(
    RangeError,
  );
  expect(
    editCategory({ ...row, version: max - 1 }, { description: null }, 500)
      .version,
  ).toBe(max);
});

test("position and revision arithmetic stops at the last safe integer", () => {
  expect(create(max - positionStep).sortOrder).toBe(max);
  expect(() => create(max - positionStep + 1)).toThrow(RangeError);
  expect(advance(max - 1)).toBe(max);
  expect(() => advance(max)).toThrow(RangeError);
});

test("clock regression cannot move an edit or a multi-row change backwards", () => {
  const row = create();
  expect(editCategory(row, { description: null }, 50)).toEqual({
    ...row,
    description: null,
    version: 2,
  });
  expect(changeTime(100, 400, 300).getTime()).toBe(400);
  expect(changeTime(0).getTime()).toBe(0);
  expect(changeTime(1, maxTimestampMs).toISOString()).toBe(
    "9999-12-31T23:59:59.999Z",
  );
});

test.each([-1, 0.5, NaN, Infinity, maxTimestampMs + 1])(
  "rejects an invalid timestamp candidate %s",
  (time) => {
    expect(() => changeTime(time)).toThrow(RangeError);
  },
);
