import {
  queryOptions,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { ApiError } from "../../shared/api/client";
import { sessionDenial, type Lookup } from "./api/session";
import { lifecycle, replaceSession, sessionKey } from "./sessionLifecycle";

function currentDeadline(client: QueryClient, generation: number) {
  const state = lifecycle(client);
  const query = client.getQueryState<Lookup>(sessionKey);
  if (
    generation !== state.generation ||
    state.writer ||
    query?.status !== "success" ||
    query.data?.status !== "verified"
  )
    return;
  const deadline = Date.parse(query.data.session.expiresAt);
  if (deadline > Date.now()) return deadline;
}

function requireCurrent(client: QueryClient, generation: number) {
  const deadline = currentDeadline(client, generation);
  if (deadline === undefined) throw new ApiError("cancelled");
  return deadline;
}

async function protectedOperation<T>(
  client: QueryClient,
  generation: number,
  signal: AbortSignal,
  send: (signal: AbortSignal) => Promise<T>,
) {
  requireCurrent(client, generation);
  try {
    const result = await send(signal);
    requireCurrent(client, generation);
    return result;
  } catch (error) {
    const denial = sessionDenial(error);
    if (
      denial &&
      !signal.aborted &&
      currentDeadline(client, generation) !== undefined
    ) {
      replaceSession(client, denial);
      lifecycle(client).notify?.();
    }
    throw error;
  }
}

export function privateQuery<T>(
  client: QueryClient,
  key: QueryKey,
  load: (signal: AbortSignal) => Promise<T>,
) {
  const { generation } = lifecycle(client);
  return queryOptions({
    queryKey: ["private", generation, ...key] as const,
    queryFn: ({ signal }) =>
      protectedOperation(client, generation, signal, load),
    retry: false,
  });
}

// A logical operation may have multiple attempts, but can never acquire a
// new generation on retry. Only auth inspects the session and its lifetime.
export function capturePrivateScope(client: QueryClient) {
  const { generation, work } = lifecycle(client);
  const expiresAt = requireCurrent(client, generation);
  return {
    signal: work.signal,
    expiresAt,
    isCurrent: () => currentDeadline(client, generation) !== undefined,
    async run<T>(
      send: (signal: AbortSignal) => Promise<T>,
      commit: (result: T) => undefined,
      owner?: AbortSignal,
    ) {
      const signal = owner
        ? AbortSignal.any([owner, work.signal])
        : work.signal;
      if (signal.aborted) throw new ApiError("cancelled");
      const result = await protectedOperation(client, generation, signal, send);
      requireCurrent(client, generation);
      if (signal.aborted) throw new ApiError("cancelled");
      commit(result);
    },
  };
}

// Keep variables in the caller's closure and out of a retained mutation cache.
// Any asynchronous preparation belongs in send. Commit is synchronous.
export async function runPrivateMutation<T>(
  client: QueryClient,
  send: (signal: AbortSignal) => Promise<T>,
  commit: (result: T) => undefined,
) {
  await capturePrivateScope(client).run(send, commit);
}
