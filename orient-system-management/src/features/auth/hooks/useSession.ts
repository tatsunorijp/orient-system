import { useEffect } from "react";
import {
  useQuery,
  useQueryClient,
  type QueryClient,
  type Query,
} from "@tanstack/react-query";
import { ApiError, type ApiClient } from "../../../shared/api/client";
import { useApiClient } from "../../../shared/api/context";
import {
  lookupSession,
  requestSignIn,
  type SignInInput,
  type Lookup,
} from "../api/session";

export const sessionKey = ["auth", "session"] as const;

function reconcilePrivateData(client: QueryClient, result: Lookup) {
  const previous = client.getQueryData<Lookup>(sessionKey);
  if (
    result.status !== "verified" ||
    previous?.status !== "verified" ||
    previous.session.user.id !== result.session.user.id ||
    previous.session.user.role !== result.session.user.role
  ) {
    // Removing private queries cancels in-flight work. Preserve the session observer.
    client.removeQueries({ queryKey: ["private"] });
  }
}

// Keep credentials out of both the query cache and the mutation cache.
export async function signIn(
  client: QueryClient,
  request: ApiClient,
  credentials: SignInInput,
  signal: AbortSignal,
) {
  let result: Lookup;
  try {
    const session = await requestSignIn(request, credentials, signal);
    result = { status: "verified", session, fromSignIn: true };
  } catch (error) {
    // A malformed success may already have changed the browser cookie.
    if (!(error instanceof ApiError && error.kind === "response")) throw error;
    await replaceSession(client, { status: "unverified" });
    throw error;
  }
  await replaceSession(client, result);
}

async function replaceSession(client: QueryClient, result: Lookup) {
  await client.cancelQueries({ queryKey: sessionKey, exact: true });
  reconcilePrivateData(client, result);
  client.setQueryData<Lookup>(sessionKey, result);
}

function revalidate(query: Query<Lookup, Error, Lookup, typeof sessionKey>) {
  return query.state.status === "success" &&
    query.state.data?.status === "verified"
    ? "always"
    : false;
}

export function useSession() {
  const request = useApiClient();
  const client = useQueryClient();
  const {
    data,
    dataUpdatedAt,
    error,
    isFetching,
    isFetchedAfterMount,
    isStale,
    refetch,
  } = useQuery({
    queryKey: sessionKey,
    queryFn: async ({ client, signal }) => {
      const result = await lookupSession(request, signal);
      signal.throwIfAborted();
      reconcilePrivateData(client, result);
      return result;
    },
    retry: false,
    networkMode: "always",
    refetchOnMount: ({ state }) =>
      state.data?.status === "verified" &&
      state.data.fromSignIn &&
      state.status === "success" &&
      !state.isInvalidated
        ? false
        : "always",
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

  // Consume this handoff once. A later protected entry must restore from GET.
  const fromSignIn = data?.status === "verified" && data.fromSignIn;
  useEffect(() => {
    if (!fromSignIn) return;
    client.setQueryData<Lookup>(
      sessionKey,
      (current) =>
        current === data
          ? { status: "verified", session: data.session }
          : undefined,
      { updatedAt: dataUpdatedAt },
    );
  }, [client, data, dataUpdatedAt, fromSignIn]);

  // The query's stale timer ends access at the fixed server deadline. Only
  // a new server response can confirm the reason for loss of access.
  const mustCheck = data?.status === "verified" && isStale && !error;
  useEffect(() => {
    if (mustCheck && !isFetching) void refetch();
  }, [mustCheck, isFetching, refetch]);

  if (
    (!isFetchedAfterMount && !fromSignIn) ||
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
