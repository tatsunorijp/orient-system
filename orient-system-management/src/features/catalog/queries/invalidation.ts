import type { QueryClient } from "@tanstack/react-query";
import { capturePrivateScope, privateKey } from "../../auth";
import { catalogKeys } from "./keys";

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
  return {
    scope,
    refresh() {
      if (!scope.isCurrent()) return;
      const cancelled = client.cancelQueries({ queryKey });
      // Observers own read failures, including paused or resumed requests.
      void cancelled
        .then(() => {
          if (scope.isCurrent())
            return client.invalidateQueries(
              { queryKey, refetchType: "active" },
              { throwOnError: true },
            );
        })
        .catch(() => {
          // Query exposes errors on the affected observers. Never resend a write.
        });
    },
  };
}
