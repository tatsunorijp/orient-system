# State management

The Manager uses the [theme controller](design-system/README.md#themes), local UI state and an in-memory TanStack Query cache. Form tooling remains undecided.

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

The [session query](../src/features/auth/hooks/useSession.ts) owns identity under `["auth", "session"]`. Each protected entry waits for a new lookup, even with a cached success. A verified session rechecks on focus and reconnect. It stays visible during a background check only while valid. The stale timer uses the server's fixed UTC deadline. At that deadline the guard hides the shell and checks again. GET never renews the seven-day session. There is no polling or automatic error retry.

| Lookup result                                 | Guard behavior                                                                                           |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Pending or past the reported deadline         | Show status and withhold protected content.                                                              |
| Valid active user and future expiry           | Render the protected layout.                                                                             |
| 401 `UNAUTHENTICATED` or `SESSION_EXPIRED`    | Replace identity with a denial and redirect to login. Only the second code shows the expiration message. |
| Unknown 401 or invalid session document       | Discard identity and offer retry without inferring the cause.                                            |
| 403, timeout, network failure or server error | Hide the shell and offer manual retry. Preserve cached identity without treating it as proof of access.  |

Prefix other private query keys with `["private"]`. When the user ID or role changes, access is denied by a session 401 or the session cannot be verified from its payload, the query removes these entries and cancels their in-flight work. The protected subtree remounts on ID or role changes to reset local state. Profile edits that preserve both keep the cache. It replaces its own result without removing the active session observer. Preserve cancellation signals so late responses cannot repopulate the cache.

Sign-in and sign-out controls are pending. Cancel outstanding session work and clear private data and sensitive drafts on confirmed loss or change of identity. On successful [sign-in](../../orient-system-be/documents/API-Contract.md#sign-in), validate the response and use its `data` to populate the session query. The response already contains the profile and expiration. Use session lookup for restoration and revalidation. Never persist credentials, cookies or private query data in browser storage.
