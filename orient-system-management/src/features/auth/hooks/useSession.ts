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
  requestSignOut,
  sessionDenial,
  signInRejection,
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

// Each client has at most one cookie-changing request. Readers may wait for
// its completion, but the gate never holds credentials or queues another POST.
const transitions = new WeakMap<QueryClient, Promise<void>>();
const sessionFilter = { queryKey: sessionKey, exact: true };

export class AuthBusyError extends Error {}

export function signIn(
  client: QueryClient,
  request: ApiClient,
  credentials: SignInInput,
  signal: AbortSignal,
) {
  return changeSession(client, signal, "signIn", async () => ({
    status: "verified",
    session: await requestSignIn(request, credentials, signal),
    handoff: true,
  }));
}

export function signOut(
  client: QueryClient,
  request: ApiClient,
  signal: AbortSignal,
) {
  return changeSession(client, signal, "signOut", async () => {
    await requestSignOut(request, signal);
    return { status: "denied", expired: false };
  });
}

async function changeSession(
  client: QueryClient,
  signal: AbortSignal,
  operation: "signIn" | "signOut",
  send: () => Promise<Lookup>,
) {
  if (transitions.has(client)) throw new AuthBusyError();
  if (signal.aborted) throw new ApiError("cancelled");
  let release!: () => void;
  transitions.set(
    client,
    new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  try {
    // Cancellation aborts the query synchronously, including any stale GET
    // whose transport ignores the signal. No await between the final check and write.
    void client.cancelQueries(sessionFilter);
    const result = await send();
    if (signal.aborted) throw new ApiError("cancelled");
    replaceSession(client, result);
  } catch (error) {
    if (!signal.aborted && operation === "signIn" && signInRejection(error))
      throw error;
    const denial =
      !signal.aborted && operation === "signOut" && sessionDenial(error);
    if (denial) {
      replaceSession(client, denial);
      return;
    }
    // An abort cannot roll back a sent request or Set-Cookie. Drop all proof
    // of identity before any independent check of the browser session.
    if (operation === "signOut") {
      replaceSession(client, { status: "unverified", signOutFailed: true });
      void client.invalidateQueries(sessionFilter);
    } else {
      replaceSession(client, { status: "unverified" });
    }
    throw error;
  } finally {
    transitions.delete(client);
    release();
  }
}

function replaceSession(client: QueryClient, result: Lookup) {
  void client.cancelQueries(sessionFilter);
  reconcilePrivateData(client, result);
  client.setQueryData<Lookup>(sessionKey, result);
}

function revalidate(query: Query<Lookup, Error, Lookup, typeof sessionKey>) {
  return query.state.status === "success" &&
    query.state.data?.status === "verified"
    ? "always"
    : false;
}

export function useSession(
  entry: "protected" | "login" | "redirect" = "protected",
) {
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
      const transition = transitions.get(client);
      if (transition) await transition;
      signal.throwIfAborted();
      const previous = client.getQueryData<Lookup>(sessionKey);
      const result = await lookupSession(request, signal);
      signal.throwIfAborted();
      reconcilePrivateData(client, result);
      if (entry !== "protected" && result.status === "verified")
        return { ...result, handoff: true as const };
      if (
        previous?.status === "unverified" &&
        previous.signOutFailed &&
        result.status !== "denied"
      ) {
        return { ...result, signOutFailed: true as const };
      }
      return result;
    },
    retry: false,
    networkMode: "always",
    refetchOnMount: ({ state }) =>
      state.status === "success" &&
      !state.isInvalidated &&
      ((entry === "protected" &&
        state.data?.status === "verified" &&
        state.data.handoff) ||
        (entry === "redirect" && state.data?.status === "denied"))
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
  const handoff =
    entry === "protected" && data?.status === "verified" && data.handoff;
  const redirectedDenial = entry === "redirect" && data?.status === "denied";
  useEffect(() => {
    if (!handoff) return;
    // Let React finish replaying mount effects in Strict Mode before consuming
    // the marker. A competing result wins the identity check below.
    queueMicrotask(() =>
      client.setQueryData<Lookup>(
        sessionKey,
        (current) =>
          current === data
            ? { status: "verified", session: data.session }
            : undefined,
        { updatedAt: dataUpdatedAt },
      ),
    );
  }, [client, data, dataUpdatedAt, handoff]);

  // The query's stale timer ends access at the fixed server deadline. Only
  // a new server response can confirm the reason for loss of access.
  const mustCheck = data?.status === "verified" && isStale && !error;
  useEffect(() => {
    if (mustCheck && !isFetching) void refetch();
  }, [mustCheck, isFetching, refetch]);

  if (
    (!isFetchedAfterMount && !handoff && !redirectedDenial) ||
    mustCheck ||
    (isFetching && (error || data?.status !== "verified"))
  ) {
    return { status: "pending" } as const;
  }
  if (error || !data || data.status === "unverified") {
    return {
      status: "error",
      signOutFailed: data?.status === "unverified" && data.signOutFailed,
      forbidden: error instanceof ApiError && error.status === 403,
      retry: () => void refetch(),
    } as const;
  }
  return data;
}
