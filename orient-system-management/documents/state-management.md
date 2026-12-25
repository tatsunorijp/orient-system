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

The [session query](../src/features/auth/hooks/useSession.ts) owns identity under `["auth", "session"]`. Protected entries wait for a fresh lookup even with cached data, except for the first entry using a just-validated sign-in or login-page restoration result. A verified session rechecks on focus and reconnect. It stays visible during a background check only while valid. The stale timer uses the server's fixed UTC deadline. At that deadline the guard hides the shell and checks again. GET never renews the seven-day session. There is no polling or automatic error retry.

| Lookup result                                 | Guard behavior                                                                                           |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Pending or past the reported deadline         | Show status and withhold protected content.                                                              |
| Valid active user and future expiry           | Render the protected layout.                                                                             |
| 401 `UNAUTHENTICATED` or `SESSION_EXPIRED`    | Replace identity with a denial and redirect to login. Only the second code shows the expiration message. |
| Unknown 401 or invalid session document       | Discard identity and offer retry without inferring the cause.                                            |
| 403, timeout, network failure or server error | Hide the shell and offer manual retry. Preserve cached identity without treating it as proof of access.  |

Prefix other private query keys with `["private"]`. When the user ID or role changes, access is denied by a session 401 or the session cannot be verified from its payload, the query removes these entries and cancels their in-flight work. The protected subtree remounts on ID or role changes to reset local state. Profile edits that preserve both keep the cache. It replaces its own result without removing the active session observer. Preserve cancellation signals so late responses cannot repopulate the cache.

### Sign-in and restoration

The [native login form](../src/features/auth/pages/LoginPage.tsx) owns the email and validation feedback. The password stays in the input until submission and clears on success or detachment. Use browser email validity and a 254-character limit. Send the password unchanged, including whitespace, with a length of 1–128 UTF-16 code units. The server normalizes email, checks access and enforces lockout after ten consecutive wrong passwords. Recovery requires an operator.

[Sign-in and sign-out](../src/features/auth/hooks/useSession.ts) share one in-flight operation per QueryClient. A WeakMap holds only a completion promise. A second writer receives AuthBusyError immediately. Reads started during a transition wait for release. Cancel obsolete reads before dispatch and before replacing identity, and check cancellation again before accepting a response. Release the gate in `finally`. Neither writer queues or retries credentials. Keep passwords, tokens and private data out of logs, URLs, persistent storage, router state and mutation variables.

A direct login visit uses GET. A redirect from a confirmed guard denial can reuse that denial. A validated sign-in POST or successful login-page GET seeds a single-use handoff to the protected observer. It consumes the marker after React's mount effects without advancing the timestamp. This avoids another GET even under development Strict Mode. Protected re-entry, refresh, focus, reconnect and the absolute deadline still verify access. The backend remains authoritative for every permission check.

### Outcomes of a session change

- A cancellation before dispatch leaves the cache untouched. Native `401 INVALID_EMAIL_OR_PASSWORD` uses one message for unknown, locked, inactive and incorrect accounts. This denial and documented pre-issuance validation, origin and rate-limit rejections preserve existing identity. A valid `Retry-After` delays resubmission. Only trusted classifications select local copy. The HTTP client retains request IDs for diagnostics.
- An interrupted connection, timeout, cancellation after possible dispatch, malformed success or uncertain HTTP result may have changed the cookie. Cancel pending work, remove private queries, replace identity with an unverified result and withhold the shell. After uncertain sign-in the user checks the session with GET before submitting again. Retain the email while the page stays mounted.
- Confirmed sign-out or a documented application denial clears private data and replaces the protected route with login. Only `SESSION_EXPIRED` produces an expiration notice. Keep the configured client and theme. Back requires a fresh protected check.
- An uncertain sign-out invalidates the session query and starts a separate GET when observed. The check uses its own signal. A later writer cancels it. A verified active session permits an explicit logout retry with feedback. Confirmed denial finishes the local sign-out. An unavailable check keeps content hidden and offers manual verification.
- A failed ordinary GET has no cookie-changing intent. The guard still blocks access on infrastructure errors as described above. It cannot recover identity discarded after an uncertain POST without a new verified response.

This coordination covers one running Manager instance. Other tabs share the browser cookie jar. Canceling a prompt or transport cannot roll back server work or rule out late cookie delivery. Revalidation reduces stale access but cannot make separate tabs or network operations atomic. See [backend session delivery](../../orient-system-be/documents/003-session-delivery.md).
