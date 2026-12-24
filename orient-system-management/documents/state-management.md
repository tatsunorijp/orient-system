# State management

The [theme controller](design-system/README.md#themes) is available today. Server state and forms are planned. The scaffold does not initialize query providers, session handling, forms or global state stores.

## State ownership

| State                                                 | Owner / mechanism                                                                   |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Backend resources, session/profile, lists and reports | TanStack Query                                                                      |
| Temporary UI state (modal, disclosure, selection)     | `useState`                                                                          |
| Complex local transitions                             | `useReducer` or a focused hook                                                      |
| Simple shared UI preferences (theme)                  | React Context, with appropriate scope                                               |
| Form values, validation, dirty/submission state       | Local form state, pending a [library decision](decisions.md#client-state-and-forms) |
| Shareable filters, sorting, pagination                | URL search parameters when useful                                                   |
| Values computed from other state                      | Derive during rendering or in pure functions                                        |

One owner per state. Do not mirror query results in React Context, Redux or independent local state unless a deliberate editable draft is needed. Do not synchronize duplicate copies through effects. Keep feature logic behind focused hooks or public APIs. See the [global store decision](decisions.md#client-state-and-forms) before introducing shared client state.

## Server state

Use stable query keys defined by their owning feature. Include relevant filters and identifiers. Keep API functions independently testable and let TanStack Query handle caching, cancellation and request lifecycles. Pass query cancellation signals to the HTTP client when supported. Configure staleness, retries and refetch policy according to resource behavior rather than using one policy blindly. Do not retry authentication or validation failures automatically.

Mutations update or invalidate the appropriate queries after confirmed success. Avoid optimistic updates for financial changes or critical order transitions unless conflict handling and rollback are designed and tested. Do not retry non-idempotent mutations without a documented safe strategy.

Represent initial loading, background refreshing, empty success, error and mutation progress distinctly when meaningful. Disable or guard duplicate submissions. Preserve useful input after recoverable errors.

## Authentication boundaries

The session query owns session identity. On logout or confirmed session invalidation, cancel in-flight private queries, clear private cached data, and prevent obsolete responses from populating a new session. Reset any feature-local sensitive drafts as appropriate. Distinguish unauthenticated responses from network failures and permission denials. Never persist session tokens in browser storage. Keep private query caches in memory by default.
