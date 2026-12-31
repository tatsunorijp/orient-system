import { normalizedName } from "../../../../../../packages/catalog/values.ts";
import type { ProductFields, ProductPatch } from "../domain/product-change.ts";
import type { IdempotentWrite, WriteContext } from "../../idempotency/index.ts";
import type { Product } from "../domain/models.ts";
import { CatalogRequestError, execute } from "./execute.ts";

export type ProductPage = {
  q?: string;
  status?: "menu" | "not_menu" | "low_stock" | "out_of_stock";
  categoryId?: string;
  offset: number;
  limit: 10 | 25 | 50;
};
type Version = { expectedVersion: number };

export type NamedProduct = Product & { categoryName: string | null };
export interface ProductReads {
  list(page: ProductPage): Promise<{ products: NamedProduct[]; total: number }>;
  find(id: string): Promise<NamedProduct | null>;
  categoryName(id: string): Promise<string | null>;
}

export type Creation = {
  path: object;
  query: object;
  body: ProductFields & Pick<Product, "imageKey">;
};
export type Edit = {
  path: { id: string };
  query: object;
  body: ProductPatch & Version & { imageKey?: string | null };
};
export type Deletion = { path: { id: string }; query: Version; body: null };

interface ProductWrites {
  create: IdempotentWrite<Creation>;
  edit: IdempotentWrite<Edit>;
  remove: IdempotentWrite<Deletion>;
}

export function productOperations(reads: ProductReads, writes: ProductWrites) {
  return {
    list(page: ProductPage) {
      return reads.list({ ...page, q: page.q && normalizedName(page.q) });
    },
    async detail(id: string) {
      const product = await reads.find(id);
      if (!product) throw new CatalogRequestError("NOT_FOUND");
      return product;
    },
    create: (context: WriteContext, body: Creation["body"]) =>
      execute(writes.create, context, { path: {}, query: {}, body }),
    edit: (context: WriteContext, id: string, body: Edit["body"]) =>
      execute(writes.edit, context, { path: { id }, query: {}, body }),
    remove: (context: WriteContext, id: string, query: Version) =>
      execute(writes.remove, context, { path: { id }, query, body: null }),
  };
}
export type Products = ReturnType<typeof productOperations>;
