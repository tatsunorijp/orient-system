import { useEffect } from "react";
import { useQuery, type Query } from "@tanstack/react-query";
import { ApiError } from "../../../shared/api/client";
import { useApiClient } from "../../../shared/api/context";
import { lookupSession, type Lookup } from "../api/session";

export const sessionKey = ["auth", "session"] as const;

function revalidate(query: Query<Lookup, Error, Lookup, typeof sessionKey>) {
  return query.state.status === "success" &&
    query.state.data?.status === "verified"
    ? "always"
    : false;
}

export function useSession() {
  const request = useApiClient();
  const { data, error, isFetching, isFetchedAfterMount, isStale, refetch } =
    useQuery({
      queryKey: sessionKey,
      queryFn: async ({ client, signal }) => {
        const result = await lookupSession(request, signal);
        signal.throwIfAborted();
        const previous = client.getQueryData<Lookup>(sessionKey);
        if (
          result.status !== "verified" ||
          previous?.status !== "verified" ||
          previous.session.user.id !== result.session.user.id ||
          previous.session.user.role !== result.session.user.role
        ) {
          // Removing private queries cancels in-flight work. Keep this observer alive
          // so a denial replaces the session without triggering another lookup.
          client.removeQueries({ queryKey: ["private"] });
        }
        return result;
      },
      retry: false,
      networkMode: "always",
      refetchOnMount: "always",
      refetchOnWindowFocus: revalidate,
      refetchOnReconnect: revalidate,
      staleTime: ({ state }) =>
        state.data?.status === "verified"
          ? Math.max(
              0,
              Date.parse(state.data.session.expiresAt) - state.dataUpdatedAt,
            )
          : 0,
    });

  // The query's stale timer ends access at the fixed server deadline. Only
  // a new server response can confirm the reason for loss of access.
  const mustCheck = data?.status === "verified" && isStale && !error;
  useEffect(() => {
    if (mustCheck && !isFetching) void refetch();
  }, [mustCheck, isFetching, refetch]);

  if (
    !isFetchedAfterMount ||
    mustCheck ||
    (isFetching && (error || data?.status !== "verified"))
  ) {
    return { status: "pending" } as const;
  }
  if (error || !data || data.status === "unverified") {
    return {
      status: "error",
      forbidden: error instanceof ApiError && error.status === 403,
      retry: () => void refetch(),
    } as const;
  }
  return data;
}
