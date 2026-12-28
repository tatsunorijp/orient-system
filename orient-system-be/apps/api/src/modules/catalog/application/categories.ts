import { normalizedName } from "../../../../../../packages/catalog/values.ts";
import {
  PreconditionFailed,
  type IdempotentWrite,
  type WriteContext,
} from "../../idempotency/index.ts";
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

export class CategoryError extends Error {
  readonly code:
    | "NOT_FOUND"
    | "VERSION_CONFLICT"
    | "CATEGORY_NAME_CONFLICT"
    | "CATALOG_CONFLICT";
  constructor(code: CategoryError["code"]) {
    super(code);
    this.code = code;
  }
}

// The write port reconciles a possible winner before exposing any assertion.
async function execute<T extends Creation | Edit | Deletion>(
  port: IdempotentWrite<T>,
  context: WriteContext,
  input: T,
) {
  try {
    return await port.execute(context, input);
  } catch (error) {
    if (error instanceof PreconditionFailed) {
      switch (error.reason) {
        case "VERSION_MISMATCH":
          throw new CategoryError("VERSION_CONFLICT");
        case "UNIQUE_CONFLICT":
          throw new CategoryError("CATEGORY_NAME_CONFLICT");
        case "MEMBERSHIP_CHANGED":
          throw new CategoryError("CATALOG_CONFLICT");
      }
    }
    throw error;
  }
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
      if (!category) throw new CategoryError("NOT_FOUND");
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
