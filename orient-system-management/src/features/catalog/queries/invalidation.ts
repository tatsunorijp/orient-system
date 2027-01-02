import { useEffect, useState } from "react";
import {
  useQueryClient,
  type QueryClient,
  type QueryFilters,
  type QueryKey,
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
export function catalogImpact(
  client: QueryClient,
  change: "categories" | "products" | "availability" | "order" | QueryKey,
) {
  const scope = capturePrivateScope(client);
  const prefixes =
    change === "categories"
      ? [
          catalogKeys.categories,
          catalogKeys.options,
          catalogKeys.products,
          catalogKeys.menu,
        ]
      : change === "products" || change === "order"
        ? [catalogKeys.products, catalogKeys.categories, catalogKeys.menu]
        : change === "availability"
          ? [catalogKeys.products, catalogKeys.menu]
          : [change];
  const targets = prefixes.map((prefix) => ({
    queryKey: privateKey(client, prefix),
  }));
  function cancel() {
    if (!scope.isCurrent()) return Promise.resolve();
    return Promise.all(
      targets.map((target) => cancelReads(client, target, scope.signal)),
    ).then(() => undefined);
  }
  function invalidate() {
    if (!scope.isCurrent()) return;
    for (const target of targets)
      void client.invalidateQueries({ ...target, refetchType: "active" });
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
export function useMissingRefresh(
  missing: boolean,
  enabled: boolean,
  source: string,
) {
  const client = useQueryClient();

  const [handoff, setHandoff] = useState<"starting" | "started">();
  if (missing && enabled && !handoff) setHandoff("starting");
  if (!missing && handoff) setHandoff(undefined);
  useEffect(() => {
    if (handoff !== "starting") return;
    let disposed = false;
    const lists = catalogImpact(
      client,
      source === "menu"
        ? catalogKeys.menu
        : source === "products"
          ? catalogKeys.productLists
          : catalogKeys.categoryLists,
    );
    void lists.refresh().then(() => {
      if (!disposed && lists.scope.isCurrent()) setHandoff("started");
    });
    return () => {
      disposed = true;
    };
  }, [handoff, source, client]);
  return handoff === "starting";
}
