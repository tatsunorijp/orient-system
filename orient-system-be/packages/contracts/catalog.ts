import { z } from "zod";
import {
  hasMenuPrice,
  inventoryUnits,
  maxMediaBytes,
  maxScaledStock,
  maxTimestampMs,
  mediaTypes,
  normalizedName,
  nullableText,
  scaleStock,
  stockScale,
  stockStatus,
  stockStatuses,
  textLimits,
  validQuantities,
} from "../catalog/values.ts";

export const catalogId = z.uuid().toLowerCase();
const categoryId = catalogId.nullable();
const count = z.int().nonnegative();
const version = z.int().positive();
const singleLine = /^[^\p{Cc}\u2028\u2029]*$/u;
// Keep maxLength in JSON Schema. Zod counts code points, while the
// catalog measures the trimmed string in UTF-16 code units.
const trimmed = (limit: number) =>
  z
    .string()
    .trim()
    .max(limit)
    // In Unicode mode, only unpaired surrogates have category Cs.
    .refine((text) => !/\p{Cs}/u.test(text))
    .refine((text) => text.length <= limit);
const searchable = (limit: number) =>
  trimmed(limit)
    .min(1)
    .refine((text) => normalizedName(text).length > 0);
const name = searchable(textLimits.name).regex(singleLine);
const subtitle = trimmed(textLimits.subtitle)
  .regex(singleLine)
  .nullable()
  .overwrite(nullableText);
const description = trimmed(textLimits.description)
  .nullable()
  .overwrite(nullableText);
export const imageKey = z
  .string()
  .max(1024)
  .regex(/^(?!\.{1,2}$)[a-zA-Z0-9._~-]+$/);
const imageUrl = z
  .url({ protocol: /^https$/ })
  .regex(/^https:\/\/[^/\s\\][^\s\\]*$/);
const quantity = z
  .number()
  .nonnegative()
  .max(maxScaledStock / stockScale)
  .refine((value) => scaleStock(value) !== null);
const menu = z.strictObject({
  isEnabled: z.boolean(),
  isAvailable: z.boolean(),
});
const inventory = z.strictObject({
  isEnabled: z.boolean(),
  unit: z.enum(inventoryUnits),
  stockQuantity: quantity,
  minimumStock: quantity.nullable(),
});

export const createMenuInput = menu.extend({
  isAvailable: z.boolean().default(true),
});
export const createInventoryInput = inventory
  .extend({
    minimumStock: inventory.shape.minimumStock.default(null),
  })
  .refine(validQuantities);

export const createCategoryInput = z.strictObject({
  name,
  description: description.default(null),
});
const productFields = {
  name,
  subtitle,
  description,
  categoryId,
  imageKey: imageKey.nullable(),
  purchasePrice: count.nullable(),
  salePrice: count.nullable(),
};
export const createProductInput = z
  .strictObject({
    name,
    subtitle: subtitle.default(null),
    description: description.default(null),
    categoryId: categoryId.default(null),
    imageKey: productFields.imageKey.default(null),
    purchasePrice: productFields.purchasePrice.default(null),
    salePrice: productFields.salePrice.default(null),
    menu: createMenuInput.nullable().default(null),
    inventory: createInventoryInput.nullable().default(null),
  })
  .refine(hasMenuPrice);

// Never apply create defaults to patches. Validate the complete state after merge.
function hasChange(input: object) {
  return Object.entries(input).some(
    ([key, value]) => key !== "expectedVersion" && value !== undefined,
  );
}
export const updateCategoryInput = z
  .strictObject({ name, description })
  .partial()
  .extend({ expectedVersion: version })
  .refine(hasChange);
export const updateProductInput = z
  .strictObject({
    ...productFields,
    menu: menu.partial().refine(hasChange).nullable(),
    inventory: inventory.partial().refine(hasChange).nullable(),
  })
  .partial()
  .extend({ expectedVersion: version })
  .refine(hasChange);

const decimal = z
  .string()
  .regex(/^(0|[1-9]\d*)$/)
  .transform(Number);
export const deleteQuery = z.strictObject({
  expectedVersion: decimal.pipe(version),
});
const limit = z.literal([10, 25, 50]);
export const categoriesQuery = z.strictObject({
  q: searchable(textLimits.description).optional(),
  offset: decimal.pipe(count).prefault("0"),
  limit: z
    .enum(["10", "25", "50"])
    .transform(Number)
    .pipe(limit)
    .prefault("25"),
});
export const productsQuery = categoriesQuery.extend({
  q: name.optional(),
  categoryId: z.union([catalogId, z.literal("uncategorized")]).optional(),
  status: z.enum(["menu", "not_menu", "low_stock", "out_of_stock"]).optional(),
});

const timestamp = z.iso.datetime().refine((text) => {
  const ms = Date.parse(text);
  // Date.parse silently truncates fractions beyond D1 millisecond precision.
  return ms >= 0 && ms <= maxTimestampMs && !/\.\d{3}\d*[1-9]/.test(text);
});

function validChronology(entity: {
  createdAt: string;
  lastUpdatedAt: string;
  version: number;
}) {
  const created = Date.parse(entity.createdAt);
  const updated = Date.parse(entity.lastUpdatedAt);
  return entity.version === 1 ? updated === created : updated >= created;
}

const entity = {
  id: catalogId,
  name,
  description,
  sortOrder: count,
  version,
  createdAt: timestamp,
  lastUpdatedAt: timestamp,
};
export const categoryDTO = z
  .strictObject({ ...entity, productCount: count })
  .refine(validChronology, { path: ["lastUpdatedAt"] });
export const productDTO = z
  .strictObject({
    ...entity,
    ...productFields,
    imageUrl: imageUrl.nullable(),
    categoryName: name.nullable(),
    menu: menu.nullable(),
    inventory: inventory.refine(validQuantities).nullable(),
    stockStatus: z.enum(stockStatuses),
  })
  .refine(validChronology, { path: ["lastUpdatedAt"] })
  .refine((p) => p.stockStatus === stockStatus(p.inventory), {
    path: ["stockStatus"],
  })
  .refine(hasMenuPrice)
  .refine((p) => (p.imageKey === null) === (p.imageUrl === null))
  .refine((p) => (p.categoryId === null) === (p.categoryName === null));

const pagination = z.strictObject({ offset: count, limit, total: count });
export const categoryResponse = z.strictObject({ data: categoryDTO });
export const productResponse = z.strictObject({ data: productDTO });
export const categoriesResponse = z.strictObject({
  data: categoryDTO.array(),
  pagination,
});
export const productsResponse = z.strictObject({
  data: productDTO.array(),
  pagination,
});
export const adminMenuData = z.strictObject({
  orderVersion: version,
  categories: categoryDTO.array(),
  products: productDTO.refine((p) => p.menu?.isEnabled === true).array(),
});
export const adminMenuResponse = z.strictObject({ data: adminMenuData });

// Explicit public allowlists stay independent of additions to Manager DTOs.
export const publicCategory = z.strictObject({
  id: catalogId,
  name,
  description,
});
export const publicProduct = z.strictObject({
  id: catalogId,
  categoryId,
  name,
  subtitle,
  description,
  imageUrl: imageUrl.nullable(),
  salePrice: count,
});
export const publicMenuData = z.strictObject({
  currency: z.string().regex(/^[A-Z]{3}$/),
  categories: publicCategory.array(),
  products: publicProduct.array(),
});
export const publicMenuResponse = z.strictObject({ data: publicMenuData });

export const reorderMenuInput = z
  .strictObject({
    expectedOrderVersion: version,
    categories: z
      .strictObject({ categoryId, productIds: catalogId.array() })
      .array(),
  })
  .refine(({ categories }) => {
    const groups = new Set<string | null>();
    const products = new Set<string>();
    for (const group of categories) {
      if (groups.has(null) || groups.has(group.categoryId)) return false;
      if (group.categoryId === null && !group.productIds.length) return false;
      groups.add(group.categoryId);
      for (const id of group.productIds) {
        if (products.has(id)) return false;
        products.add(id);
      }
    }
    return true;
  });
export const reorderMenuData = z.strictObject({ orderVersion: version });
export const reorderMenuResponse = z.strictObject({ data: reorderMenuData });
export const mediaUploadData = z.strictObject({
  key: imageKey,
  url: imageUrl,
  contentType: z.enum(mediaTypes),
  sizeBytes: z.int().positive().max(maxMediaBytes),
});
export const mediaUploadResponse = z.strictObject({ data: mediaUploadData });

export type CreateMenuInput = z.infer<typeof createMenuInput>;
export type CreateInventoryInput = z.infer<typeof createInventoryInput>;
export type CreateProductInput = z.infer<typeof createProductInput>;
export type UpdateProductInput = z.infer<typeof updateProductInput>;
export type CreateCategoryInput = z.infer<typeof createCategoryInput>;
export type UpdateCategoryInput = z.infer<typeof updateCategoryInput>;
export type DeleteQuery = z.infer<typeof deleteQuery>;
export type ProductsQuery = z.infer<typeof productsQuery>;
export type CategoriesQuery = z.infer<typeof categoriesQuery>;
export type CategoryDTO = z.infer<typeof categoryDTO>;
export type ProductDTO = z.infer<typeof productDTO>;
export type CategoryResponse = z.infer<typeof categoryResponse>;
export type ProductResponse = z.infer<typeof productResponse>;
export type CategoriesResponse = z.infer<typeof categoriesResponse>;
export type ProductsResponse = z.infer<typeof productsResponse>;
export type AdminMenuData = z.infer<typeof adminMenuData>;
export type AdminMenuResponse = z.infer<typeof adminMenuResponse>;
export type PublicCategory = z.infer<typeof publicCategory>;
export type PublicProduct = z.infer<typeof publicProduct>;
export type PublicMenuData = z.infer<typeof publicMenuData>;
export type PublicMenuResponse = z.infer<typeof publicMenuResponse>;
export type ReorderMenuInput = z.infer<typeof reorderMenuInput>;
export type ReorderMenuData = z.infer<typeof reorderMenuData>;
export type ReorderMenuResponse = z.infer<typeof reorderMenuResponse>;
export type MediaUploadData = z.infer<typeof mediaUploadData>;
export type MediaUploadResponse = z.infer<typeof mediaUploadResponse>;
