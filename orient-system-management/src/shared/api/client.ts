import type { RuntimeConfig } from "../config/runtime";
import { ApiError, withRequestTimeout } from "./transport";

export { ApiError };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type Parameter = string | number | boolean;
export type QueryParameters = Readonly<
  Record<string, Parameter | readonly Parameter[] | undefined>
>;

export type RequestOptions = {
  signal: AbortSignal;
  timeoutMs?: number;
  query?: QueryParameters;
} & (
  | { method: "GET" | "DELETE"; json?: never }
  | { method: "POST"; json?: Record<string, unknown> }
  | { method: "PATCH" | "PUT"; json: Record<string, unknown> }
);

function destination(base: string, path: string, query?: QueryParameters) {
  if (!/^\/api\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path))
    throw new ApiError("request");
  const url = new URL(path, base);
  if (url.origin !== base || url.protocol !== "https:")
    throw new ApiError("request");
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      if (
        typeof item !== "string" &&
        typeof item !== "boolean" &&
        !Number.isFinite(item)
      )
        throw new ApiError("request");
      url.searchParams.append(key, String(item));
    }
  }
  return url;
}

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
  // A Manager 401 must match the closed application error contract before
  // callers can act on its code. Native sign-in errors have a separate shape.
  const valid =
    (response.status !== 401 ||
      !envelope ||
      (document &&
        Object.keys(document).length === 1 &&
        Object.keys(envelope).length === 3 &&
        typeof envelope.requestId === "string" &&
        /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(
          envelope.requestId,
        ))) &&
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
  function request(
    path: string,
    options: RequestOptions,
    decode: "empty",
  ): Promise<void>;
  function request<T>(
    path: string,
    options: RequestOptions,
    decode: (body: unknown) => T | undefined,
  ): Promise<T>;
  async function request<T>(
    path: string,
    { method, signal: caller, json, query, timeoutMs }: RequestOptions,
    decode: "empty" | ((body: unknown) => T | undefined),
  ): Promise<T | void> {
    let url: URL;
    let body: string | undefined;
    try {
      url = destination(apiBaseUrl, path, query);
      if (
        !["GET", "POST", "PATCH", "PUT", "DELETE"].includes(method) ||
        (json !== undefined &&
          (["GET", "DELETE"].includes(method) || !isRecord(json))) ||
        (json === undefined && ["PATCH", "PUT"].includes(method))
      )
        throw new ApiError("request");
      body = JSON.stringify(json);
      if (json !== undefined && !body?.startsWith("{"))
        throw new ApiError("request");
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
        if (decode === "empty" && response.ok)
          return { response, payload: await response.text() };
        const payload = await readPayload(response);
        return { response, payload };
      },
      timeoutMs,
    );

    if (!response.ok) throw httpError(response, payload);
    if (decode === "empty" && payload === "") return;
    const result =
      decode === "empty" || payload === undefined ? undefined : decode(payload);
    if (result === undefined) {
      throw new ApiError(
        "response",
        response.status,
        undefined,
        requestId(response),
      );
    }
    return result;
  }
  return request;
}

export type ApiClient = ReturnType<typeof createApiClient>;
