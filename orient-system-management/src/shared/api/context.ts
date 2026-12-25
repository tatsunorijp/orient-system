import { createContext, useContext } from "react";
import type { ApiClient } from "./client";

export const ApiClientContext = createContext<ApiClient | null>(null);

export function useApiClient(): ApiClient {
  const request = useContext(ApiClientContext);
  if (!request)
    throw new Error("An API-dependent route requires configuration.");
  return request;
}
