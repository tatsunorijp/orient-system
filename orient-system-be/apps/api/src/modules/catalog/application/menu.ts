import type { IdempotentWrite, WriteContext } from "../../idempotency/index.ts";
import type { CountedCategory } from "../domain/category.ts";
import type { Category, Product } from "../domain/models.ts";
import type { Group, RequestedOrder } from "../domain/menu.ts";
import type { NamedProduct } from "./products.ts";
import { execute } from "./execute.ts";

export type Replacement = { path: object; query: object; body: RequestedOrder };
export interface MenuReads {
  admin(): Promise<{
    orderVersion: number;
    categories: CountedCategory[];
    products: NamedProduct[];
  }>;
  published(): Promise<{
    categories: Pick<Category, "id" | "name" | "description">[];
    products: (Pick<
      Product,
      "id" | "categoryId" | "name" | "description" | "subtitle" | "imageUrl"
    > & { salePrice: number })[];
  }>;
}

export function menuOperations(
  reads: MenuReads,
  replace: IdempotentWrite<Replacement>,
) {
  return {
    ...reads,
    reorder(
      context: WriteContext,
      input: {
        expectedOrderVersion: number;
        categories: { categoryId: string | null; productIds: string[] }[];
      },
    ) {
      // Compact, lossless semantic input keeps even an all-empty-category
      // menu inside the shared 64 KiB canonical fingerprint budget.
      const categories = input.categories.map(
        ({ categoryId, productIds }): Group => [categoryId, ...productIds],
      );
      return execute(replace, context, {
        path: {},
        query: {},
        body: { expectedOrderVersion: input.expectedOrderVersion, categories },
      });
    },
  };
}
export type Menu = ReturnType<typeof menuOperations>;
