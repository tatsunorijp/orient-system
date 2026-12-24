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

export async function loadConfig(signal: AbortSignal): Promise<RuntimeConfig> {
  const response = await fetch("/config.json", {
    signal,
    mode: "same-origin",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw new Error("Manager configuration unavailable.");
  return parseConfig(await response.json());
}
