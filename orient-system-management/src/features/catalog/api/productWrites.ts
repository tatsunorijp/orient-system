import { productsPath } from "../../../shared/api/catalog";
import type { WriteAction } from "../../operations";
import { validName, validText } from "./fields";
import {
  decodeProduct,
  quantity,
  validSubtitle,
  type Inventory,
  type Menu,
  type ProductDTO,
  type Unit,
} from "./products";
import { catalogCopy } from "../copy";
import { productCopy as copy } from "../productCopy";

export type Photo = Blob | null | undefined;
export function draftFor(p?: ProductDTO) {
  return {
    name: p?.name ?? "",
    subtitle: p?.subtitle ?? "",
    description: p?.description ?? "",
    categoryId: p?.categoryId ?? "",
    purchasePrice: String(p?.purchasePrice ?? ""),
    salePrice: String(p?.salePrice ?? ""),
    menu: p?.menu?.isEnabled ?? false,
    available: p?.menu?.isAvailable ?? true,
    tracked: p?.inventory?.isEnabled ?? false,
    unit: p?.inventory?.unit ?? ("unit" as Unit),
    stock: String(p?.inventory?.stockQuantity ?? 0),
    minimum: String(p?.inventory?.minimumStock ?? ""),
    confirmed: false,
    photo: undefined as Photo,
  };
}
export type Draft = ReturnType<typeof draftFor>;
type Changes = Partial<
  Pick<
    ProductDTO,
    | "name"
    | "subtitle"
    | "description"
    | "categoryId"
    | "purchasePrice"
    | "salePrice"
  >
> & { inventory?: Partial<Inventory>; menu?: Partial<Menu>; imageKey?: null };
type Target = { id: string; expectedVersion: number };
type FormChange = {
  changes: Changes;
  photo?: Blob;
  inline?: never;
};
type ProductEdit = Target & { method: "PATCH"; oldKey: string | null };
export type ProductIntent =
  | ({ method: "POST" } & FormChange)
  | (ProductEdit & FormChange)
  | ({
      inline: true;
      changes: { menu: { isAvailable: boolean } };
      photo?: never;
    } & ProductEdit)
  | ({ method: "DELETE"; inline?: never; photo?: never } & Target);

function price(text: string) {
  const value = text.trim();
  if (!value) return null;
  if (/^\d+$/.test(value) && Number.isSafeInteger(Number(value)))
    return Number(value);
}
export function validateProduct(
  d: Draft,
  p: ProductDTO | undefined,
  categories: readonly { value: string }[],
) {
  const errors: Partial<Record<keyof Draft | "size", string>> = {};
  const name = d.name.trim(),
    subtitle = d.subtitle.trim() || null,
    description = d.description.trim() || null,
    categoryId = d.categoryId || null;
  if (!validName(name)) errors.name = catalogCopy.invalidName;
  if (subtitle && !validSubtitle(subtitle))
    errors.subtitle = copy.invalidSubtitle;
  if (description && !validText(description, 1000))
    errors.description = catalogCopy.invalidDescription;
  if (categoryId && !categories.some((c) => c.value === categoryId))
    errors.categoryId = copy.missingCategory;
  const purchasePrice = price(d.purchasePrice),
    salePrice = price(d.salePrice);
  if (purchasePrice === undefined) errors.purchasePrice = copy.invalidPrice;
  if (salePrice === undefined) errors.salePrice = copy.invalidPrice;
  else if (d.menu && salePrice === null) errors.salePrice = copy.saleRequired;

  const stockQuantity = quantity(d.stock, d.unit),
    minimumStock = d.minimum.trim() ? quantity(d.minimum, d.unit) : null;
  const old = p?.inventory;
  const unitChanged = !!old && d.tracked && old.unit !== d.unit;
  const invalid =
    d.unit === "unit" || d.unit === "pair" ? copy.whole : copy.decimal;
  if (d.tracked) {
    if (stockQuantity === undefined) errors.stock = invalid;
    if (minimumStock === undefined) errors.minimum = invalid;
    if (unitChanged && !d.confirmed) errors.confirmed = copy.confirmUnit;
  }
  const changes: Changes = {};
  if (name !== p?.name) changes.name = name;
  if (subtitle !== (p?.subtitle ?? null)) changes.subtitle = subtitle;
  if (description !== (p?.description ?? null))
    changes.description = description;
  if (categoryId !== (p?.categoryId ?? null)) changes.categoryId = categoryId;
  if (
    purchasePrice !== (p?.purchasePrice ?? null) ||
    (unitChanged && p?.purchasePrice != null)
  )
    changes.purchasePrice = purchasePrice;
  if (salePrice !== (p?.salePrice ?? null)) changes.salePrice = salePrice;
  if (d.photo === null && p?.imageKey) changes.imageKey = null;
  const menu: Partial<Menu> = {};
  if (d.menu !== !!p?.menu?.isEnabled) menu.isEnabled = d.menu;
  if (d.menu && d.available !== p?.menu?.isAvailable)
    menu.isAvailable = d.available;
  if (Object.keys(menu).length) changes.menu = menu;
  const inventory: Partial<Inventory> = {};
  if (d.tracked !== !!old?.isEnabled) inventory.isEnabled = d.tracked;
  if (d.tracked) {
    if (d.unit !== old?.unit) inventory.unit = d.unit;
    if (unitChanged || stockQuantity !== old?.stockQuantity)
      inventory.stockQuantity = stockQuantity;
    if (unitChanged || minimumStock !== (old?.minimumStock ?? null))
      inventory.minimumStock = minimumStock;
  }
  if (Object.keys(inventory).length) changes.inventory = inventory;
  const body = {
    ...(p && { expectedVersion: p.version }),
    ...changes,
    ...(d.photo && { imageKey: "0".repeat(36) }),
  };
  if (new TextEncoder().encode(JSON.stringify(body)).length > 8192)
    errors.size = catalogCopy.tooLarge;
  const valid = !Object.keys(errors).length;
  const changed = !!d.photo || !!Object.keys(changes).length;
  const target = {
    changes,
    photo: d.photo ?? undefined,
  };
  const intent: ProductIntent | undefined =
    valid && changed
      ? p
        ? {
            ...target,
            method: "PATCH",
            id: p.id,
            expectedVersion: p.version,
            oldKey: p.imageKey,
          }
        : { ...target, method: "POST" }
      : undefined;
  return { errors, intent, unitChanged, stockQuantity, minimumStock };
}

export function productWrite(
  intent: ProductIntent,
  origin: string,
  imageKey: string | undefined,
  commit: (product?: ProductDTO) => undefined,
): WriteAction<ProductDTO> {
  if (intent.method === "DELETE")
    return {
      method: "DELETE",
      path: `${productsPath}/${intent.id}`,
      query: { expectedVersion: intent.expectedVersion },
      decode: "empty",
      commit: () => commit(),
    };
  const json = { ...intent.changes, ...(imageKey && { imageKey }) };
  // Capture the association once. An explicit null clears it, while omission
  // on an edit preserves the verified detail or list row, even on replay.
  const expectedImage =
    json.imageKey === undefined && intent.method === "PATCH"
      ? intent.oldKey
      : (json.imageKey ?? null);
  if (intent.method === "POST")
    return {
      method: "POST",
      path: productsPath,
      json,
      commit,
      decode(body) {
        const product = decodeProduct(body, origin);
        if (product?.version === 1 && product.imageKey === expectedImage)
          return product;
      },
    };
  const { id, expectedVersion } = intent;
  return {
    method: "PATCH",
    path: `${productsPath}/${id}`,
    json: { expectedVersion, ...json },
    commit,
    decode(body) {
      const product = decodeProduct(body, origin);
      if (product?.id === id && product.imageKey === expectedImage)
        return product;
    },
  };
}
