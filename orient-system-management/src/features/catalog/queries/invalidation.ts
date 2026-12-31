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
  const cancel = () =>
    scope.isCurrent() ? client.cancelQueries({ queryKey }) : Promise.resolve();
  return {
    scope,
    cancel,
    refresh(cancelled = cancel(), onStarted?: () => void) {
      void cancelled
        .then(() => {
          if (!scope.isCurrent()) return;
          // Observers own GET failures. An editor may mount once invalidation
          // starts, independently of a slow, paused or failed list read.
          const refresh = client.invalidateQueries(
            { queryKey, refetchType: "active" },
            { throwOnError: true },
          );
          onStarted?.();
          return refresh;
        })
        .catch(() => {
          // Query exposes errors on the affected observers. Never resend a write.
        });
    },
  };
}
