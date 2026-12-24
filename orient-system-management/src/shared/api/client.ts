import type { RuntimeConfig } from "../config/runtime";

type Failure = "request" | "network" | "cancelled" | "response" | "http";

export class ApiError extends Error {
  constructor(
    readonly kind: Failure,
    readonly status?: number,
    readonly code?: string,
    readonly requestId?: string,
    readonly retryAfter?: string,
  ) {
    super(`API ${kind} failure`);
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type RequestOptions = { signal: AbortSignal } & (
  | { method: "GET"; json?: never }
  | { method: "POST"; json?: Record<string, unknown> }
  | { method: "PATCH"; json: Record<string, unknown> }
);

function httpError(response: Response, body: unknown) {
  const error = isRecord(body) && isRecord(body.error) ? body.error : undefined;
  const code = error?.code;
  return new ApiError(
    "http",
    response.status,
    typeof code === "string" && /^[A-Z][A-Z0-9_]*$/.test(code)
      ? code
      : undefined,
    response.headers.get("X-Request-Id") ??
      (typeof error?.requestId === "string" ? error.requestId : undefined),
    response.headers.get("Retry-After") ?? undefined,
  );
}

export function createApiClient({ apiBaseUrl }: RuntimeConfig) {
  return async function request<T>(
    path: string,
    { method, signal, json }: RequestOptions,
    decode: (body: unknown) => T | undefined,
  ): Promise<T> {
    if (
      !/^\/api\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path) ||
      !["GET", "POST", "PATCH"].includes(method)
    ) {
      throw new ApiError("request");
    }
    const url = new URL(path, apiBaseUrl);
    if (url.origin !== apiBaseUrl || url.protocol !== "https:")
      throw new ApiError("request");

    let body: string | undefined;
    try {
      body = JSON.stringify(json);
    } catch {
      throw new ApiError("request");
    }

    let response: Response;
    let payload: unknown;
    try {
      signal.throwIfAborted();
      response = await fetch(url, {
        method,
        signal,
        body,
        headers:
          body === undefined
            ? undefined
            : { "Content-Type": "application/json" },
        credentials: "include",
        cache: "no-store",
        redirect: "error",
      });
      if (
        /^application\/json(?:;|$)/i.test(
          response.headers.get("Content-Type") ?? "",
        )
      ) {
        try {
          payload = await response.json();
        } catch (error) {
          if (
            signal.aborted ||
            (response.ok && !(error instanceof SyntaxError))
          )
            throw error;
          // Preserve the HTTP status even when its error document is unreadable.
        }
      }
      signal.throwIfAborted();
    } catch {
      throw new ApiError(signal.aborted ? "cancelled" : "network");
    }

    if (!response.ok) throw httpError(response, payload);
    const result = payload === undefined ? undefined : decode(payload);
    if (result === undefined) {
      throw new ApiError(
        "response",
        response.status,
        undefined,
        response.headers.get("X-Request-Id") ?? undefined,
      );
    }
    return result;
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
