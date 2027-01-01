import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ApiClient } from "../../shared/api/client";
import { useApiClient } from "../../shared/api/context";
import type {
  DeleteWrite,
  JsonWrite,
  UploadWrite,
  PreparedWrite,
} from "../../shared/api/keyed";
import { capturePrivateScope } from "../auth";
import { failedAttempt, type OperationState } from "./outcome";
import { readClock, retryTiming } from "./retryWindow";

export type WriteAction<T> =
  | ((JsonWrite<T> | UploadWrite<T>) & { commit: (value: T) => undefined })
  | (DeleteWrite & { commit: () => undefined });

type Scope = ReturnType<typeof capturePrivateScope>;
interface Lifetime {
  scope: Scope;
  expiry: number;
  attempt?: AbortController;
  retry?: (requested: boolean) => boolean;
  timer?: number;
}

function createOperation(client: QueryClient, api: ApiClient) {
  const ready = Object.freeze({ phase: "ready" } as const);
  let state: OperationState = ready;
  let active: Lifetime | undefined;
  let mounted = false;
  let notify: (() => void) | undefined;

  function publish(next: OperationState) {
    if (
      next.phase === "localFailure" ||
      next.phase === "rejected" ||
      (next.phase === "succeeded" && !next.commitFailed)
    )
      release();
    state = Object.freeze(next);
    notify?.();
  }

  function release() {
    const previous = active;
    active = undefined;
    if (!previous) return;
    previous.scope.signal.removeEventListener("abort", retire);
    window.clearTimeout(previous.expiry);
    window.clearTimeout(previous.timer);
    previous.retry = undefined;
    previous.attempt?.abort();
  }

  function retire() {
    release();
    publish(ready);
  }

  function current(owner: Lifetime) {
    if (active !== owner) return false;
    if (owner.scope.isCurrent()) return true;
    retire();
    return false;
  }

  async function attempt<T>(
    owner: Lifetime,
    write: PreparedWrite<T>,
    commit: (value: T) => undefined,
    start = readClock(),
    previous?: ReturnType<typeof readClock>,
  ) {
    if (!current(owner)) return;
    const controller = new AbortController();
    owner.attempt = controller;
    owner.retry = undefined;
    window.clearTimeout(owner.timer);
    const live = () => current(owner) && owner.attempt === controller;

    try {
      await owner.scope.run(
        write.send,
        (value) => {
          if (!live()) return;
          owner.attempt = undefined;
          // The server has confirmed success. A local exception cannot undo it.
          let commitFailed = false;
          try {
            commit(value);
          } catch {
            commitFailed = true;
          }
          if (current(owner)) publish({ phase: "succeeded", commitFailed });
        },
        controller.signal,
      );
    } catch (error) {
      if (!live()) return;
      owner.attempt = undefined;
      const outcome = failedAttempt(
        write.method,
        error,
        !!previous,
        write.resource,
      );
      if (outcome.phase !== "recovery") {
        publish(outcome);
        return;
      }
      const { retryAfter, ...feedback } = outcome;
      const failed = readClock();
      let last = previous ?? start;
      function check(retry = false): boolean {
        if (!current(owner) || owner.retry !== check) return false;
        window.clearTimeout(owner.timer);
        const now = readClock();
        const timing = retryTiming(start, last, failed, now, retryAfter);
        last = now;
        if (!timing) {
          owner.retry = undefined;
          publish({
            phase: "needsReconciliation",
            reason: "expired",
            showAlert: true,
            requestId: feedback.requestId,
            status: feedback.status,
          });
          return false;
        }
        if (retry && timing.canRetry) {
          publish({ phase: "pending" });
          void attempt(owner, write, commit, start, now);
          return true;
        }
        publish({ ...feedback, canRetry: timing.canRetry });
        owner.timer = window.setTimeout(() => check(), timing.checkIn);
        return false;
      }
      owner.retry = check;
      check();
    }
  }

  function submit<T>(action: WriteAction<T>): boolean {
    if (
      !mounted ||
      state.phase === "pending" ||
      state.phase === "recovery" ||
      state.phase === "needsReconciliation" ||
      (state.phase === "succeeded" && state.commitFailed)
    )
      return false;
    let scope: Scope;
    try {
      scope = capturePrivateScope(client);
    } catch {
      return false;
    }
    release();
    const owner: Lifetime = {
      scope,
      expiry: window.setTimeout(retire, scope.expiresAt - Date.now()),
    };
    active = owner;
    scope.signal.addEventListener("abort", retire);
    // Reserve synchronously, including during caller-controlled serialization.
    publish({ phase: "pending" });
    try {
      // Narrow the empty response separately so JSON commits always receive T.
      if (action.method === "DELETE") {
        const { commit } = action;
        void attempt(owner, api.prepareWrite(action), () => commit());
      } else {
        void attempt(owner, api.prepareWrite(action), action.commit);
      }
    } catch {
      if (current(owner)) publish({ phase: "localFailure" });
    }
    return true;
  }

  function cancel() {
    if (state.phase === "localFailure") return retire();
    if (!active || !current(active)) return;
    if (state.phase === "recovery") {
      window.clearTimeout(active.timer);
      active.retry = undefined;
      publish({
        phase: "needsReconciliation",
        reason: "cancelled",
        showAlert: false,
        requestId: state.requestId,
        status: state.status,
      });
    } else if (state.phase === "needsReconciliation") {
      publish({ ...state, showAlert: false });
    }
  }

  return {
    client,
    api,
    mount() {
      mounted = true;
      return () => {
        mounted = false;
        release();
        state = ready;
      };
    },
    subscribe(listener: () => void) {
      notify = listener;
      return () => {
        notify = undefined;
      };
    },
    snapshot: () => state,
    submit,
    retry: () => state.phase === "recovery" && active?.retry?.(true) === true,
    cancel,
    resolveReconciliation() {
      if (
        state.phase === "needsReconciliation" ||
        (state.phase === "succeeded" && state.commitFailed)
      )
        retire();
    },
  };
}

export function useBlockingOperation() {
  const client = useQueryClient();
  const api = useApiClient();
  const [owner, setOwner] = useState(() => createOperation(client, api));
  // React retries this render before commit. Only the layout cleanup retires
  // the committed owner, so an abandoned render cannot interrupt its work.
  if (owner.client !== client || owner.api !== api)
    setOwner(createOperation(client, api));
  useLayoutEffect(() => owner.mount(), [owner]);
  const state = useSyncExternalStore(owner.subscribe, owner.snapshot);
  // An old dialog or a delayed reconciliation must never act on a newer state.
  return {
    state,
    submit: owner.submit,
    retry: () => owner.snapshot() === state && owner.retry(),
    cancel: () => {
      if (owner.snapshot() === state) owner.cancel();
    },
    resolveReconciliation: () => {
      if (owner.snapshot() === state) owner.resolveReconciliation();
    },
  };
}
