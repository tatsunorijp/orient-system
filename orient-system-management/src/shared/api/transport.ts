type Failure =
  "request" | "network" | "cancelled" | "timeout" | "response" | "http";

export class ApiError extends Error {
  constructor(
    readonly kind: Failure,
    readonly status?: number,
    readonly code?: string,
    readonly requestId?: string,
    readonly retryAfter?: string,
    readonly format?: "application" | "native",
  ) {
    super(`API ${kind} failure`);
  }
}

const defaultTimeout = 15_000;

export function validateTimeout(timeoutMs = defaultTimeout) {
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 2_147_483_647
  )
    throw new ApiError("request");
}

// Bound the whole operation, including body reads, even if a transport
// ignores cancellation. Only the derived signal belongs to this request.
export async function withRequestTimeout<T>(
  caller: AbortSignal,
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs = defaultTimeout,
): Promise<T> {
  if (caller.aborted) throw new ApiError("cancelled");
  validateTimeout(timeoutMs);

  const controller = new AbortController();
  const cancel = () => controller.abort(new ApiError("cancelled"));
  const timer = setTimeout(
    () => controller.abort(new ApiError("timeout")),
    timeoutMs,
  );
  const { signal } = controller;
  caller.addEventListener("abort", cancel);
  try {
    const interrupted = new Promise<never>((_, reject) => {
      signal.onabort = () => reject(signal.reason);
    });
    const result = await Promise.race([operation(signal), interrupted]);
    signal.throwIfAborted();
    return result;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof ApiError) throw error;
    throw new ApiError("network");
  } finally {
    clearTimeout(timer);
    signal.onabort = null;
    caller.removeEventListener("abort", cancel);
  }
}
