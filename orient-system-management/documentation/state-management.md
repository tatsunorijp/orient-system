# State management

The [theme controller](design-system.md) is available today. Server state and forms are planned. The scaffold does not initialize query providers, session handling, forms or global state stores.

## 1. State ownership

| State                                                 | Owner / mechanism                            |
| ----------------------------------------------------- | -------------------------------------------- |
| Backend resources, session/profile, lists and reports | TanStack Query                               |
| Temporary UI state (modal, disclosure, selection)     | `useState`                                   |
| Complex local transitions                             | `useReducer` or a focused hook               |
| Simple shared UI preferences (theme)                  | React Context, with appropriate scope        |
| Form values, validation, dirty/submission state       | React Hook Form and Zod when appropriate     |
| Shareable filters, sorting, pagination                | URL search parameters when useful            |
| Values computed from other state                      | Derive during rendering or in pure functions |

One owner per state. Do not mirror query results in React Context, Redux or independent local state unless a deliberate editable draft is needed. Do not synchronize duplicate copies through effects.

## 2. Server state

Use stable query keys defined by their owning feature. Include relevant filters and identifiers. Keep API functions independently testable and let TanStack Query handle caching, cancellation and request lifecycles. Pass query cancellation signals to the HTTP client when supported. Configure staleness, retries and refetch policy according to resource behavior rather than using one policy blindly. Do not retry authentication or validation failures automatically.

Mutations update or invalidate the appropriate queries after confirmed success. Avoid optimistic updates for financial changes or critical order transitions unless conflict handling and rollback are designed and tested. Do not retry non-idempotent mutations without a documented safe strategy.

Represent initial loading, background refreshing, empty success, error and mutation progress distinctly when meaningful. Disable or guard duplicate submissions. Preserve useful input after recoverable errors.

## 3. Authentication boundaries

Session identity belongs to the session query, not a duplicated global user store. On logout or confirmed session invalidation, cancel in-flight private queries, clear private cached data, and prevent obsolete responses from populating a new session. Reset any feature-local sensitive drafts as appropriate. Distinguish unauthenticated responses from network failures and permission denials. Never persist private query caches or session tokens in browser storage by default.

## 4. Redux decision

Do not add Redux or Zustand initially. Redux Toolkit is a valid future option for complex client-owned state spanning multiple features: offline order drafts, multi-step editing across routes, undo/redo, or coordinated workflows. Evaluate when such a need is demonstrated. If adopted alongside TanStack Query, keep the store focused on client state; do not create a second cache for the same server resources. RTK Query would be an alternative server-state solution, not a second default cache.

Keep feature logic behind focused hooks or public APIs so a future state implementation can change without rewriting visual components. Do not add interfaces solely to anticipate a hypothetical store migration.
