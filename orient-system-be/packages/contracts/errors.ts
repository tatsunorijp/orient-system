export const errors = {
  IDEMPOTENCY_KEY_REQUIRED: [400, "Provide an Idempotency-Key."],
  INVALID_IDEMPOTENCY_KEY: [400, "Provide a single UUID as Idempotency-Key."],
  IDEMPOTENCY_CONFLICT: [
    409,
    "This key was already used for a different request.",
  ],
  INVALID_JSON: [400, "Malformed JSON."],
  UNAUTHENTICATED: [401, "Sign in to continue."],
  SESSION_EXPIRED: [401, "Your session has expired. Sign in again."],
  FORBIDDEN: [403, "You do not have permission to perform this action."],
  CSRF_INVALID: [403, "Invalid request origin."],
  NOT_FOUND: [404, "Resource not found."],
  ACCOUNT_LOCKED: [409, "Password recovery is required."],
  LAST_OWNER: [409, "Keep at least one active owner."],
  FILE_TOO_LARGE: [413, "Request body too large."],
  UNSUPPORTED_MEDIA_TYPE: [415, "Send JSON."],
  VALIDATION_ERROR: [422, "Invalid request fields."],
  RATE_LIMITED: [429, "Too many attempts. Try again later."],
  SERVICE_UNAVAILABLE: [503, "Service unavailable."],
} as const;
export type ErrorCode = keyof typeof errors;
