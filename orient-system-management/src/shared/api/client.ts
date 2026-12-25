import type { RuntimeConfig } from "../config/runtime";
import { ApiError, withRequestTimeout } from "./transport";

export { ApiError };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type RequestOptions = { signal: AbortSignal; timeoutMs?: number } & (
  | { method: "GET"; json?: never }
  | { method: "POST"; json?: Record<string, unknown> }
  | { method: "PATCH"; json: Record<string, unknown> }
);

function requestId(response: Response, fallback?: unknown) {
  const id = response.headers.get("X-Request-Id") ?? fallback;
  return typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id)
    ? id
    : undefined;
}

function httpError(response: Response, body: unknown) {
  const document = isRecord(body) ? body : undefined;
  const envelope = isRecord(document?.error) ? document.error : undefined;
  const error = document && "error" in document ? envelope : document;
  const code = error?.code;
  const valid =
    typeof error?.message === "string" &&
    typeof code === "string" &&
    /^[A-Z][A-Z0-9_]{0,127}$/.test(code);
  const retryAfter = response.headers.get("Retry-After");
  return new ApiError(
    "http",
    response.status,
    valid ? code : undefined,
    requestId(response, envelope?.requestId),
    retryAfter &&
      (/^\d+$/.test(retryAfter) ||
        new Date(retryAfter).toUTCString() === retryAfter)
      ? retryAfter
      : undefined,
    valid ? (envelope ? "application" : "native") : undefined,
  );
}

async function readPayload(response: Response): Promise<unknown> {
  if (
    !/^application\/json(?:;|$)/i.test(
      response.headers.get("Content-Type") ?? "",
    )
  )
    return;
  try {
    return await response.json();
  } catch (error) {
    // An unreadable error document must not hide its HTTP status.
    if (response.ok && !(error instanceof SyntaxError)) throw error;
  }
}

export function createApiClient({ apiBaseUrl }: RuntimeConfig) {
  return async function request<T>(
    path: string,
    { method, signal: caller, json, timeoutMs }: RequestOptions,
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

    const { response, payload } = await withRequestTimeout(
      caller,
      async (signal) => {
        const response = await fetch(url, {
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
        const payload = await readPayload(response);
        return { response, payload };
      },
      timeoutMs,
    );

    if (!response.ok) throw httpError(response, payload);
    const result = payload === undefined ? undefined : decode(payload);
    if (result === undefined) {
      throw new ApiError(
        "response",
        response.status,
        undefined,
        requestId(response),
      );
    }
    return result;
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
