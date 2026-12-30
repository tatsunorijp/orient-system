import type { RuntimeConfig } from "../config/runtime";
import {
  successStatus,
  type DeleteWrite,
  type JsonWrite,
  type KeyedWrite,
  type PreparedWrite,
} from "./keyed";
import { ApiError, validateTimeout, withRequestTimeout } from "./transport";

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

function retryAfter(response: Response) {
  const value = response.headers.get("Retry-After");
  if (value && (/^\d+$/.test(value) || new Date(value).toUTCString() === value))
    return value;
}

function httpError(response: Response, body: unknown, keyed: boolean) {
  const document = isRecord(body) ? body : undefined;
  const envelope = isRecord(document?.error) ? document.error : undefined;
  const error = document && "error" in document ? envelope : document;
  const code = error?.code;
  // Keyed rejections and private 401s need the closed application contract.
  // Native Access errors keep their separate shape.
  const header = response.headers.get("X-Request-Id");
  const closedEnvelope =
    document &&
    envelope &&
    Object.keys(document).length === 1 &&
    Object.keys(envelope).length === 3 &&
    typeof envelope.requestId === "string" &&
    /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(
      envelope.requestId,
    );
  // A missing resource can be review evidence only with a correlated envelope.
  const trustedShape =
    keyed || response.status === 404
      ? closedEnvelope && (header === null || header === envelope.requestId)
      : response.status !== 401 || !envelope || closedEnvelope;
  const valid =
    trustedShape &&
    typeof error?.message === "string" &&
    typeof code === "string" &&
    /^[A-Z][A-Z0-9_]{0,127}$/.test(code);
  return new ApiError(
    "http",
    response.status,
    valid ? code : undefined,
    requestId(response, envelope?.requestId),
    retryAfter(response),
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

type Decoder<T> = "empty" | ((body: unknown) => T | undefined);

function prepare(
  base: string,
  path: string,
  { method, query, json }: Omit<RequestOptions, "signal">,
) {
  try {
    const url = destination(base, path, query);
    if (
      !["GET", "POST", "PATCH", "PUT", "DELETE"].includes(method) ||
      (json !== undefined &&
        (["GET", "DELETE"].includes(method) || !isRecord(json))) ||
      (json === undefined && ["PATCH", "PUT"].includes(method))
    )
      throw new ApiError("request");
    const body = JSON.stringify(json);
    if (json !== undefined && !body?.startsWith("{"))
      throw new ApiError("request");
    return { href: url.href, method, body };
  } catch {
    throw new ApiError("request");
  }
}

async function execute<T>(
  { href, method, body }: ReturnType<typeof prepare>,
  caller: AbortSignal,
  timeoutMs: number | undefined,
  decode: Decoder<T>,
  keyed?: { key: string; status: number },
): Promise<T | void> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (keyed) headers["Idempotency-Key"] = keyed.key;

  let received: Response | undefined;
  const { response, payload } = await withRequestTimeout(
    caller,
    async (signal) => {
      const response = await fetch(new URL(href), {
        method,
        signal,
        body,
        headers: body === undefined && !keyed ? undefined : headers,
        credentials: "include",
        cache: "no-store",
        redirect: "error",
      });
      signal.throwIfAborted();
      received = response;
      if (decode === "empty" && response.ok)
        return { response, payload: await response.text() };
      const payload = await readPayload(response);
      return { response, payload };
    },
    timeoutMs,
  ).catch((error: unknown) => {
    // Headers may arrive before a stalled or interrupted response body.
    if (keyed && received && error instanceof ApiError)
      throw new ApiError(
        error.kind,
        received.status,
        undefined,
        requestId(received),
        retryAfter(received),
      );
    throw error;
  });

  if (!response.ok) throw httpError(response, payload, !!keyed);
  const invalid = () =>
    new ApiError("response", response.status, undefined, requestId(response));
  if (keyed && response.status !== keyed.status) throw invalid();
  if (decode === "empty" && payload === "") return;
  if (decode === "empty" || payload === undefined) throw invalid();
  try {
    const result = decode(payload);
    if (result !== undefined) return result;
  } catch (error) {
    if (!keyed) throw error;
  }
  throw invalid();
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
    options: RequestOptions,
    decode: Decoder<T>,
  ): Promise<T | void> {
    return execute(
      prepare(apiBaseUrl, path, options),
      options.signal,
      options.timeoutMs,
      decode,
    );
  }

  function prepareWrite<T>(write: JsonWrite<T>): PreparedWrite<T>;
  function prepareWrite(write: DeleteWrite): PreparedWrite<void>;
  function prepareWrite<T>(write: KeyedWrite<T>): PreparedWrite<T | void> {
    try {
      const snapshot = { ...write };
      const status = successStatus(snapshot);
      const { method, path, timeoutMs, decode } = snapshot;
      validateTimeout(timeoutMs);
      const prepared = prepare(apiBaseUrl, path, snapshot);
      const key = crypto.randomUUID();
      if (
        !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(
          key,
        )
      )
        throw new ApiError("request");
      return Object.freeze({
        method,
        send: (signal: AbortSignal) =>
          execute(prepared, signal, timeoutMs, decode, { key, status }),
      });
    } catch {
      throw new ApiError("request");
    }
  }
  return Object.assign(request, { prepareWrite });
}

export type ApiClient = ReturnType<typeof createApiClient>;
