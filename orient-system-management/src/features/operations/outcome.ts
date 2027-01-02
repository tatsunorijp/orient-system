import { ApiError } from "../../shared/api/client";
import type { KeyedWrite, PreparedWrite } from "../../shared/api/keyed";

type Method = KeyedWrite<unknown>["method"];

function rejection(
  method: Method,
  error: ApiError,
  resource: PreparedWrite<unknown>["resource"],
) {
  if (error.kind !== "http" || error.format !== "application") return;
  const { status, code } = error;
  switch (status) {
    case 400:
      if (
        code === "IDEMPOTENCY_KEY_REQUIRED" ||
        code === "INVALID_IDEMPOTENCY_KEY" ||
        (resource !== "media" && method !== "DELETE" && code === "INVALID_JSON")
      )
        return code;
      break;
    case 403:
      if (code === "FORBIDDEN" || code === "CSRF_INVALID") return code;
      break;
    case 404:
      if (resource !== "menu" && method !== "POST" && code === "NOT_FOUND")
        return code;
      break;
    case 409:
      if (
        resource === "media" &&
        method === "DELETE" &&
        code === "MEDIA_IN_USE"
      )
        return code;
      if (
        code === "IDEMPOTENCY_CONFLICT" ||
        (resource !== "media" && code === "CATALOG_CONFLICT") ||
        (resource === "category" &&
          method !== "DELETE" &&
          code === "CATEGORY_NAME_CONFLICT") ||
        (resource !== "media" &&
          method !== "POST" &&
          code === "VERSION_CONFLICT")
      )
        return code;
      break;
    case 413:
      if (code === "FILE_TOO_LARGE") return code;
      break;
    case 415:
      if (method !== "DELETE" && code === "UNSUPPORTED_MEDIA_TYPE") return code;
      break;
    case 422:
      if (
        code === "MENU_CAPACITY_EXCEEDED" &&
        ((resource === "category" && method === "POST") ||
          (resource === "product" && method !== "DELETE"))
      )
        return code;
      if (code === "VALIDATION_ERROR") return code;
  }
}

type Rejection = NonNullable<ReturnType<typeof rejection>>;
type Diagnostic = { requestId?: string; status?: number };

export type OperationState =
  | { phase: "ready" }
  | { phase: "pending" }
  | { phase: "localFailure" }
  | { phase: "succeeded"; commitFailed: boolean }
  | ({
      phase: "rejected";
      code: Exclude<Rejection, "IDEMPOTENCY_CONFLICT">;
    } & Diagnostic)
  | ({
      phase: "recovery";
      reason: "timeout" | "uncertain";
      canRetry: boolean;
    } & Diagnostic)
  | ({
      phase: "needsReconciliation";
      reason: "cancelled" | "expired" | Rejection;
      showAlert: boolean;
    } & Diagnostic);

export function failedAttempt(
  method: Method,
  failure: unknown,
  retry: boolean,
  resource: PreparedWrite<unknown>["resource"] = "category",
) {
  const error = failure instanceof ApiError ? failure : new ApiError("network");
  const { requestId, status } = error;
  const code = rejection(method, error, resource);
  if (code) {
    // A rejection describes this attempt only. It cannot disprove a prior commit.
    if (retry || code === "IDEMPOTENCY_CONFLICT")
      return {
        phase: "needsReconciliation",
        reason: code,
        showAlert: true,
        requestId,
        status,
      } as const;
    return { phase: "rejected", code, requestId, status } as const;
  }
  return {
    phase: "recovery",
    reason: error.kind === "timeout" ? "timeout" : "uncertain",
    requestId,
    status,
    retryAfter: status === 503 || status === 429 ? error.retryAfter : undefined,
  } as const;
}
