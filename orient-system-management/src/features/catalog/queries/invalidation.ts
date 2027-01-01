import { useEffect, useState } from "react";
import {
  useQueryClient,
  type QueryClient,
  type QueryFilters,
} from "@tanstack/react-query";
import { withRequestTimeout } from "../../../shared/api/transport";
import { capturePrivateScope, privateKey } from "../../auth";
import { catalogKeys } from "./keys";

// Bound the handoff separately from the HTTP deadline. A cancellation that
// never settles must not strand an admitted write behind the loading dialog.
export function cancelReads(
  client: QueryClient,
  filters: QueryFilters,
  signal: AbortSignal,
) {
  const cancelled = client.cancelQueries(filters);
  return withRequestTimeout(signal, () => cancelled);
}

// Capture both before dispatch. A later continuation must never acquire a
// replacement generation, even for a new login by the same staff member.
export function categoryImpact(
  client: QueryClient,
  prefix:
    | typeof catalogKeys.categoryLists
    | typeof catalogKeys.categories = catalogKeys.categories,
) {
  const scope = capturePrivateScope(client);
  const queryKey = privateKey(client, prefix);
  const cancel = () =>
    scope.isCurrent()
      ? cancelReads(client, { queryKey }, scope.signal)
      : Promise.resolve();
  function invalidate() {
    if (!scope.isCurrent()) return;
    // The visible observers own completion, errors and offline pauses.
    void client.invalidateQueries({ queryKey, refetchType: "active" });
  }
  return {
    scope,
    cancel,
    invalidate,
    async refresh() {
      try {
        await cancel();
        invalidate();
      } catch {
        // No continuation after retirement or a failed cancellation.
      }
    },
  };
}

// A trusted missing detail also requires a list refresh. Keep the current
// blocker through cancellation, even if the editor sets its sticky warning.
export function useMissingRefresh(missing: boolean, enabled: boolean) {
  const client = useQueryClient();
  const [lists] = useState(() =>
    categoryImpact(client, catalogKeys.categoryLists),
  );
  const [handoff, setHandoff] = useState<"starting" | "started">();
  if (missing && enabled && !handoff) setHandoff("starting");
  if (!missing && handoff) setHandoff(undefined);
  useEffect(() => {
    if (handoff !== "starting") return;
    let disposed = false;
    void lists.refresh().then(() => {
      if (!disposed && lists.scope.isCurrent()) setHandoff("started");
    });
    return () => {
      disposed = true;
    };
  }, [handoff, lists]);
  return handoff === "starting";
}
