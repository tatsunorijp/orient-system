import { CatalogRequestError, execute } from "./execute.ts";
import { normalizedName } from "../../../../../../packages/catalog/values.ts";
import type { IdempotentWrite, WriteContext } from "../../idempotency/index.ts";
import type { CountedCategory, CategoryFields } from "../domain/category.ts";

type Page = { q?: string; offset: number; limit: 10 | 25 | 50 };
export interface CategoryReads {
  list(page: Page): Promise<{ categories: CountedCategory[]; total: number }>;
  find(id: string): Promise<CountedCategory | null>;
}

type Version = { expectedVersion: number };
type Target = { id: string };
export type Creation = { path: object; query: object; body: CategoryFields };
export type Edit = {
  path: Target;
  query: object;
  body: Partial<CategoryFields> & Version;
};
export type Deletion = { path: Target; query: Version; body: null };

interface CategoryWrites {
  create: IdempotentWrite<Creation>;
  edit: IdempotentWrite<Edit>;
  remove: IdempotentWrite<Deletion>;
}

export function categoryOperations(
  reads: CategoryReads,
  writes: CategoryWrites,
) {
  return {
    list(page: Page) {
      return reads.list({ ...page, q: page.q && normalizedName(page.q) });
    },
    async detail(id: string) {
      const category = await reads.find(id);
      if (!category) throw new CatalogRequestError("NOT_FOUND");
      return category;
    },
    create: (context: WriteContext, body: Creation["body"]) =>
      execute(writes.create, context, { path: {}, query: {}, body }),
    edit: (context: WriteContext, id: string, body: Edit["body"]) =>
      execute(writes.edit, context, { path: { id }, query: {}, body }),
    remove: (context: WriteContext, id: string, query: Version) =>
      execute(writes.remove, context, { path: { id }, query, body: null }),
  };
}
export type Categories = ReturnType<typeof categoryOperations>;
