import { ApiError, withRequestTimeout } from "../api/transport";

export interface RuntimeConfig {
  readonly apiBaseUrl: string;
}

export function parseConfig(value: unknown): RuntimeConfig {
  if (
    !value ||
    typeof value !== "object" ||
    !("apiBaseUrl" in value) ||
    typeof value.apiBaseUrl !== "string" ||
    !/^https:\/\/[^/\\@?#%\s\p{Cc}]+\/?$/iu.test(value.apiBaseUrl) ||
    /:\/?$/.test(value.apiBaseUrl)
  ) {
    throw new Error("Expected an absolute HTTPS API origin.");
  }

  const url = new URL(value.apiBaseUrl);
  if (url.protocol !== "https:" || !url.hostname || url.pathname !== "/") {
    throw new Error("Invalid API origin.");
  }
  return { apiBaseUrl: url.origin };
}

export async function loadConfig(
  caller: AbortSignal,
  timeoutMs?: number,
): Promise<RuntimeConfig> {
  const value: unknown = await withRequestTimeout(
    caller,
    async (signal) => {
      const response = await fetch("/config.json", {
        signal,
        mode: "same-origin",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
      });
      if (!response.ok) throw new ApiError("http", response.status);
      try {
        return await response.json();
      } catch (error) {
        if (error instanceof SyntaxError)
          throw new ApiError("response", response.status);
        throw error;
      }
    },
    timeoutMs,
  );
  return parseConfig(value);
}
