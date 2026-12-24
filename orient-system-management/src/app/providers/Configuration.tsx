import { useQuery } from "@tanstack/react-query";
import { Outlet } from "react-router";
import { createApiClient } from "../../shared/api/client";
import { loadConfig } from "../../shared/config/runtime";
import { copy } from "../copy";
import { Failure, Loading } from "../layouts/PublicLayout";

export function Configuration() {
  const config = useQuery({
    queryKey: ["config"],
    queryFn: ({ signal }) => loadConfig(signal),
    select: createApiClient,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    networkMode: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  if (config.isPending) return <Loading message={copy.loading} />;
  if (config.isError)
    return <Failure message={copy.setup} retry={() => void config.refetch()} />;
  return <Outlet context={config.data} />;
}
