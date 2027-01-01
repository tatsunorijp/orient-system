// Only bounded categories cross adapter boundaries. Never attach a provider
// exception as a cause here. It can contain a query and its bound values.
export type FailureCategory =
  | "configuration"
  | "database"
  | "storage"
  | "auth_provider"
  | "session_issuance"
  | "session_lookup"
  | "session_revocation"
  | "contract_serialization"
  | "unexpected";

export class OperationFailure extends Error {
  readonly category: FailureCategory;

  constructor(category: FailureCategory) {
    super(category);
    this.category = category;
  }
}

export async function runOperation<T>(
  category: FailureCategory,
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof OperationFailure) throw error;
    throw new OperationFailure(category);
  }
}
