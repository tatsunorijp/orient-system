import { expect, test } from "vitest";
import {
  maxScaledStock,
  normalizedName,
  scaleStock,
  unscaleStock,
  validQuantities,
} from "../packages/catalog/values.ts";
import type { InventoryConfiguration } from "../apps/api/src/modules/catalog/domain/models.ts";
import {
  CatalogError,
  mergeConfiguration,
  publiclyVisible,
  stockStatus,
} from "../apps/api/src/modules/catalog/domain/product.ts";

const empty = {
  menu: null,
  inventory: null,
  purchasePrice: null,
  salePrice: null,
};
const menu = { isEnabled: true, isAvailable: false };
const inventory: InventoryConfiguration = {
  isEnabled: true,
  unit: "kg",
  stockQuantity: 1.001,
  minimumStock: 2,
};
const both = { menu, inventory, purchasePrice: 0, salePrice: 15 };

function rejectsChange(
  current: Parameters<typeof mergeConfiguration>[0],
  change: Parameters<typeof mergeConfiguration>[1],
  code: CatalogError["code"],
) {
  expect(() => mergeConfiguration(current, change)).toThrow(
    expect.toSatisfy(
      (error: unknown) => error instanceof CatalogError && error.code === code,
    ),
  );
}

test("display text and Unicode lookup keys have distinct semantics", () => {
  expect(normalizedName("  CAFÉ  Crème  ")).toBe("cafe  creme");
  expect(normalizedName("cafe\u0301  cre\u0300me")).toBe("cafe  creme");
  expect(normalizedName("İ\u1ab0")).toBe("i");
  expect(normalizedName("\u0301 \u1ab0")).toBe("");
  expect(normalizedName("\u0301  Café  ")).toBe("cafe");
  expect(normalizedName("寿司")).toBe("寿司");
  expect(normalizedName("a  b")).not.toBe(normalizedName("a b"));
});

test("decimal quantities round-trip exactly through thousandths", () => {
  for (const [quantity, scaled] of [
    [0, 0],
    [0.1, 100],
    [0.001, 1],
    [1.001, 1001],
    [1.01, 1010],
    [2 ** 43, maxScaledStock],
  ]) {
    expect(scaleStock(quantity)).toBe(scaled);
    expect(unscaleStock(scaled)).toBe(quantity);
  }
  for (let i = 0; i < 1000; i++)
    expect(scaleStock(unscaleStock(maxScaledStock - i))).toBe(
      maxScaledStock - i,
    );
  for (const value of [
    -1,
    0.0001,
    1.0011,
    0.1 + 0.2,
    1e-7,
    1.2e-8,
    NaN,
    Infinity,
    -Infinity,
    2 ** 43 + 1,
    Number.MAX_SAFE_INTEGER,
  ])
    expect(scaleStock(value)).toBeNull();
  for (const value of [-1, 1.1, NaN, Infinity, maxScaledStock + 1])
    expect(() => unscaleStock(value)).toThrow(RangeError);
});

test("all six units enforce their precision on both quantities even when disabled", () => {
  for (const unit of ["unit", "pair", "g", "kg", "ml", "l"] as const) {
    const whole = {
      unit,
      isEnabled: false,
      stockQuantity: 1,
      minimumStock: 10,
    };
    expect(validQuantities(whole)).toBe(true);
    const fractional = unit !== "unit" && unit !== "pair";
    for (const field of ["stockQuantity", "minimumStock"]) {
      expect(validQuantities({ ...whole, [field]: 1.001 })).toBe(fractional);
      expect(validQuantities({ ...whole, [field]: 1.0001 })).toBe(false);
      expect(validQuantities({ ...whole, [field]: -1 })).toBe(false);
    }
  }
});

test("first configuration needs complete state and applies only first-use defaults", () => {
  expect(mergeConfiguration(empty, { menu: null, inventory: null })).toEqual(
    empty,
  );
  expect(
    mergeConfiguration(empty, { menu: { isEnabled: true }, salePrice: 0 }),
  ).toEqual({
    ...empty,
    menu: { isEnabled: true, isAvailable: true },
    salePrice: 0,
  });
  expect(
    mergeConfiguration(empty, {
      inventory: { isEnabled: false, unit: "pair", stockQuantity: 0 },
    }).inventory,
  ).toEqual({
    isEnabled: false,
    unit: "pair",
    stockQuantity: 0,
    minimumStock: null,
  });
  expect(mergeConfiguration(empty, both)).toEqual(both);
  rejectsChange(empty, { menu: { isAvailable: true } }, "INCOMPLETE_MENU");
  rejectsChange(empty, { menu }, "SALE_PRICE_REQUIRED");
  for (const change of [
    { inventory: { isEnabled: false } },
    { inventory: { unit: "g" as const, stockQuantity: 0 } },
    { inventory: { isEnabled: true, unit: "l" as const } },
  ])
    rejectsChange(empty, change, "INCOMPLETE_INVENTORY");
});

test("patches preserve omitted values, disabling and re-enabling are lossless", () => {
  const disabled = mergeConfiguration(both, {
    menu: { isEnabled: false },
    inventory: { isEnabled: false },
  });
  expect(disabled).toEqual({
    ...both,
    menu: { ...menu, isEnabled: false },
    inventory: { ...inventory, isEnabled: false },
  });
  expect(
    mergeConfiguration(disabled, {
      menu: { isEnabled: true },
      inventory: { isEnabled: true },
    }),
  ).toEqual(both);
  expect(
    mergeConfiguration(disabled, {
      purchasePrice: null,
      salePrice: null,
      inventory: { minimumStock: null },
    }),
  ).toEqual({
    ...disabled,
    purchasePrice: null,
    salePrice: null,
    inventory: { ...disabled.inventory, minimumStock: null },
  });
  expect(
    mergeConfiguration(both, { salePrice: 0, inventory: { stockQuantity: 0 } }),
  ).toEqual({
    ...both,
    salePrice: 0,
    inventory: { ...inventory, stockQuantity: 0 },
  });
  expect(
    mergeConfiguration(both, { menu: { isEnabled: false }, salePrice: null })
      .salePrice,
  ).toBeNull();
  rejectsChange(both, { menu: null }, "MENU_REMOVAL_FORBIDDEN");
  rejectsChange(both, { inventory: null }, "INVENTORY_REMOVAL_FORBIDDEN");
  rejectsChange(both, { salePrice: null }, "SALE_PRICE_REQUIRED");
  rejectsChange(both, { salePrice: 1.2 }, "INVALID_SALE_PRICE");
  rejectsChange(both, { purchasePrice: -1 }, "INVALID_PURCHASE_PRICE");
  rejectsChange(
    both,
    { inventory: { minimumStock: 0.0001 } },
    "INVALID_STOCK_QUANTITIES",
  );
  rejectsChange(
    { ...empty, menu: { ...menu, isEnabled: false } },
    { menu: { isEnabled: true } },
    "SALE_PRICE_REQUIRED",
  );
});

test("changing units requires both quantities and re-entry or clearing of any existing cost", () => {
  const next = { unit: "unit" as const, stockQuantity: 3, minimumStock: null };
  for (const patch of [
    { unit: next.unit, stockQuantity: 3 },
    { unit: next.unit, minimumStock: null },
  ])
    rejectsChange(
      both,
      { inventory: patch },
      "UNIT_CHANGE_QUANTITIES_REQUIRED",
    );
  rejectsChange(
    both,
    { inventory: next },
    "UNIT_CHANGE_PURCHASE_PRICE_REQUIRED",
  );
  const changed = mergeConfiguration(both, {
    inventory: next,
    purchasePrice: 0,
  });
  expect(changed.inventory).toEqual({ ...next, isEnabled: true });
  expect(
    mergeConfiguration(both, { inventory: next, purchasePrice: null })
      .purchasePrice,
  ).toBeNull();
  expect(
    mergeConfiguration({ ...both, purchasePrice: null }, { inventory: next })
      .inventory,
  ).toEqual(changed.inventory);
  rejectsChange(
    changed,
    { inventory: { stockQuantity: 0.1 } },
    "INVALID_STOCK_QUANTITIES",
  );
  rejectsChange(
    changed,
    { inventory: { minimumStock: 0.1 } },
    "INVALID_STOCK_QUANTITIES",
  );
});

test("low stock is an inclusive warning and zero has precedence", () => {
  expect(stockStatus(null)).toBe("not_tracked");
  expect(stockStatus({ ...inventory, isEnabled: false })).toBe("not_tracked");
  expect(stockStatus({ ...inventory, stockQuantity: 0 })).toBe("out_of_stock");
  expect(stockStatus(inventory)).toBe("low_stock");
  expect(stockStatus({ ...inventory, stockQuantity: 2 })).toBe("low_stock");
  for (const minimumStock of [null, 0, 1])
    expect(stockStatus({ ...inventory, minimumStock })).toBe("in_stock");
});

test("visibility covers deletion, membership, manual availability, tracking, zero and replenishment", () => {
  const menus = [
    null,
    ...[false, true].flatMap((isEnabled) =>
      [false, true].map((isAvailable) => ({ isEnabled, isAvailable })),
    ),
  ];
  const inventories = [
    null,
    ...[false, true].flatMap((isEnabled) =>
      [0, 1].map((stockQuantity) => ({
        ...inventory,
        isEnabled,
        stockQuantity,
      })),
    ),
  ];
  for (const deletedAt of [null, new Date()])
    for (const menu of menus)
      for (const inventory of inventories) {
        const product = { deletedAt, menu, inventory, salePrice: 0 };
        const hidden =
          deletedAt !== null ||
          !menu?.isEnabled ||
          !menu.isAvailable ||
          (inventory?.isEnabled && inventory.stockQuantity === 0);
        expect(publiclyVisible(product)).toBe(!hidden);
      }
  expect(
    publiclyVisible({
      ...both,
      menu: { ...menu, isAvailable: true },
      deletedAt: null,
      salePrice: null,
    }),
  ).toBe(false);
});
