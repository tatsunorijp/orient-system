import { useQuery } from "@tanstack/react-query";
import { Outlet } from "react-router";
import { createApiClient } from "../../shared/api/client";
import { ApiClientContext } from "../../shared/api/context";
import { loadConfig } from "../../shared/config/runtime";
import { copy } from "../copy";
import { Failure, Loading } from "../layouts/PublicLayout";

export function Configuration() {
  const config = useQuery({
    queryKey: ["config"],
    queryFn: async ({ signal }) => createApiClient(await loadConfig(signal)),
    staleTime: "static",
    gcTime: Infinity,
    retry: false,
    networkMode: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  if (config.isPending) return <Loading message={copy.loading} />;
  if (config.isError)
    return <Failure message={copy.setup} retry={() => void config.refetch()} />;
  return (
    <ApiClientContext value={config.data}>
      <Outlet />
    </ApiClientContext>
  );
}
