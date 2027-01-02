import {
  PreconditionFailed,
  type IdempotentWrite,
  type WriteContext,
} from "../../idempotency/index.ts";
export class CatalogRequestError extends Error {
  readonly code:
    | "VALIDATION_ERROR"
    | "MENU_CAPACITY_EXCEEDED"
    | "NOT_FOUND"
    | "VERSION_CONFLICT"
    | "CATEGORY_NAME_CONFLICT"
    | "MEDIA_IN_USE"
    | "CATALOG_CONFLICT";
  constructor(code: CatalogRequestError["code"]) {
    super(code);
    this.code = code;
  }
}

// The write port reconciles a possible winner before exposing any assertion.
export async function execute<
  T extends { path: object; query: object; body: unknown },
>(port: IdempotentWrite<T>, context: WriteContext, input: T) {
  try {
    return await port.execute(context, input);
  } catch (error) {
    if (error instanceof PreconditionFailed) {
      switch (error.reason) {
        case "VERSION_MISMATCH":
          throw new CatalogRequestError("VERSION_CONFLICT");
        case "UNIQUE_CONFLICT":
          throw new CatalogRequestError("CATEGORY_NAME_CONFLICT");
        case "REFERENCE_CHANGED":
        case "MEMBERSHIP_CHANGED":
          throw new CatalogRequestError("CATALOG_CONFLICT");
      }
    }
    throw error;
  }
}
