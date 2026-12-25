import type { QueryClient } from "@tanstack/react-query";
import type { Lookup } from "./api/session";

export const sessionKey = ["auth", "session"] as const;
export const sessionFilter = { queryKey: sessionKey, exact: true };

// Only coordination metadata lives here. The query owns all identity data.
type Lifecycle = {
  generation: number;
  work: AbortController;
  writer?: Promise<void>;
  recheck?: boolean;
  tabBatch?: Promise<void>;
  notify?: () => void;
};
const clients = new WeakMap<QueryClient, Lifecycle>();

export function lifecycle(client: QueryClient): Lifecycle {
  let state = clients.get(client);
  if (!state) {
    state = { generation: 0, work: new AbortController() };
    clients.set(client, state);
  }
  return state;
}

export function discardPrivateData(client: QueryClient) {
  const state = lifecycle(client);
  const previous = state.work;
  state.generation++;
  state.work = new AbortController();
  previous.abort();
  client.removeQueries({ queryKey: ["private"] });
}

export function reconcilePrivateData(client: QueryClient, result: Lookup) {
  const previous = client.getQueryData<Lookup>(sessionKey);
  if (
    result.status !== "verified" ||
    previous?.status !== "verified" ||
    previous.session.user.id !== result.session.user.id ||
    previous.session.user.role !== result.session.user.role ||
    previous.session.expiresAt !== result.session.expiresAt
  ) {
    discardPrivateData(client);
    // A tab-triggered read starts unverified, so it can never echo a notice.
    if (previous?.status === "verified" && result.status !== "unverified")
      lifecycle(client).notify?.();
  }
}

export function replaceSession(client: QueryClient, result: Lookup) {
  void client.cancelQueries(sessionFilter);
  // Explicit cookie transitions start a new lifetime even for the same user.
  discardPrivateData(client);
  client.setQueryData<Lookup>(sessionKey, result);
}

export function recheckSession(client: QueryClient) {
  replaceSession(client, { status: "unverified" });
  void client.invalidateQueries(sessionFilter);
}
