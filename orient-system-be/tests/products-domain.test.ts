import { expect, test } from "vitest";
import {
  mergeProduct,
  productOrder,
} from "../apps/api/src/modules/catalog/domain/product-change.ts";
import type { Product } from "../apps/api/src/modules/catalog/domain/models.ts";

const product: Product = {
  id: "id",
  name: "Café",
  categoryId: null,
  subtitle: "Hot",
  description: "Fresh",
  imageKey: null,
  imageUrl: null,
  salePrice: 0,
  purchasePrice: 10,
  menu: { isEnabled: true, isAvailable: false },
  inventory: {
    isEnabled: true,
    unit: "kg",
    stockQuantity: 0.1,
    minimumStock: null,
  },
  sortOrder: 100,
  version: 1,
  createdAt: new Date(1),
  lastUpdatedAt: new Date(1),
  deletedAt: null,
};

test("PROD-11 no-op identity depends on every effective field, including display-only changes", () => {
  expect(
    mergeProduct(product, {
      name: "Café",
      menu: { isAvailable: false },
      inventory: { minimumStock: null, stockQuantity: 0.1 },
    }),
  ).toBe(product);
  for (const change of [
    { name: "Cafe" },
    { name: "CAFÉ" },
    { subtitle: null },
    { description: null },
    { categoryId: "other" },
    { purchasePrice: null },
    { salePrice: 1 },
    { menu: { isAvailable: true } },
    { menu: { isEnabled: false } },
    { inventory: { isEnabled: false } },
    { inventory: { stockQuantity: 0 } },
    { inventory: { minimumStock: 0 } },
    {
      inventory: { unit: "l", stockQuantity: 0.1, minimumStock: null },
      purchasePrice: 10,
    },
  ] as const)
    expect(mergeProduct(product, change)).not.toBe(product);
});

test("PROD-12 append and revision decisions are independent of manual availability and inventory", () => {
  const off = { ...product, menu: { isEnabled: false, isAvailable: true } };
  const move = { ...off, categoryId: "other" };
  const missing = { ...product, menu: null };
  for (const [current, next, append, structural] of [
    [null, product, true, true],
    [null, off, true, false],
    [null, missing, true, false],
    [product, null, false, true],
    [off, null, false, false],
    [missing, null, false, false],
    [product, off, false, true],
    [off, product, true, true],
    [missing, off, false, false],
    [off, move, true, false],
    [product, move, true, true],
    [move, product, true, true],
    [product, { ...product, categoryId: "other" }, true, true],
    [
      product,
      {
        ...product,
        inventory: null,
        menu: { isEnabled: true, isAvailable: true },
      },
      false,
      false,
    ],
  ] as const)
    expect(productOrder(current, next)).toMatchObject({ append, structural });
});
