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

### Private queries and mutations

Import `privateQuery` and `runPrivateMutation` from the [auth entry point](../src/features/auth/index.ts). Keep endpoint-specific HTTP calls and decoders in the owning feature. Use a protected component's QueryClient and configured API client. For example, given a feature's `load` and `save` functions and its public filter values:

```ts
const options = privateQuery(client, [featureName, "list", filters], (signal) =>
  load(request, filters, signal),
);
const result = useQuery(options);

async function submit() {
  await runPrivateMutation(
    client,
    (signal) => save(request, draft, signal),
    () => {
      void client.invalidateQueries({ queryKey: options.queryKey });
    },
  );
}
```

- The helper builds `["private", generation, ...featureKey]`. Include every filter and resource identifier used by the request. Reuse the returned key for targeted updates. Do not include credentials, session tokens, profile documents or sensitive form inputs. Keep the current session and public configuration under their own keys.
- The [lifecycle](../src/features/auth/sessionLifecycle.ts) assigns an in-memory generation per QueryClient. Identity comes only from the session query. A new sign-in, logout, invalidation, cross-tab reconciliation, different ID, role or fixed deadline retires the previous generation, aborts private work and removes private queries. An ordinary profile update with the same identity, role and deadline preserves them. The protected subtree remounts on identity, role or deadline changes.
- Pass the signal to every request. The helpers refuse work without current verified access, while a cookie writer runs or after the deadline. They reject late successes and ignore stale denials, even after a same-user login. Complete asynchronous work inside the sending callback and keep cache writes inside the synchronous commit callback. Handle pending state and duplicate submission locally. No private mutation variables or results are retained in TanStack's mutation cache.
- A lost response or abort cannot undo a server write. Never replay it automatically. Reconcile the relevant resource from the Backend under a verified session before considering a new submission. Keep private state out of browser storage, history, logs and persisted or offline queues.

For supported keyed writes use [blocking operations](blocking-operations.md#consumer-example). The feature workflow owns the in-memory request, synchronous gate and reconciliation obligation across editor lifetimes. The editor owns its draft. Auth exposes `capturePrivateScope(client)` so retries use the same generation and private mutation checks. Its `run` method combines the workflow signal with the generation signal. Only explicit recovery may repeat an uncertain write.

### Authentication failures on private operations

[Protected operations](../src/features/auth/privateOperations.ts) use the same denial classifier as session lookup and logout. Only an application 401 with the documented error envelope, UUID request ID and `UNAUTHENTICATED` or `SESSION_EXPIRED` can replace identity with confirmed denial. The first current denial retires the generation and cancels obsolete reads. SessionGuard alone navigates to login, preserving an allowlisted destination. Only confirmed expiry selects the expiration message. A forbidden operation, native login rejection, unknown code or malformed error stays with its caller. The session lookup itself handles unverifiable identity according to the table above. No denial handler retries a request or calls itself through another session lookup.

### Sign-in and restoration

The [native login form](../src/features/auth/pages/LoginPage.tsx) owns the email and validation feedback. The password stays in the input until submission and clears on success or detachment. Use browser email validity and a 254-character limit. Send the password unchanged, including whitespace, with a length of 1–128 UTF-16 code units. The server normalizes email, checks access and enforces lockout after ten consecutive wrong passwords. Recovery requires an operator.

[Sign-in and sign-out](../src/features/auth/hooks/useSession.ts) share one in-flight operation per QueryClient. A WeakMap holds coordination metadata, including the completion promise, generation, cancellation controller and tab notification callback. A second writer receives AuthBusyError immediately. Reads started during a transition wait for release. Cancel obsolete reads before dispatch and before replacing identity, and check cancellation again before accepting a response. Release the gate in `finally`. Neither writer queues or retries credentials. Keep passwords, tokens and private data out of logs, URLs, persistent storage, router state and mutation variables.

A direct login visit uses GET. A redirect from a confirmed guard denial can reuse that denial. A validated sign-in POST or successful login-page GET seeds a single-use handoff to the protected observer. It consumes the marker after React's mount effects without advancing the timestamp. This avoids another GET even under development Strict Mode. Protected re-entry, refresh, focus, reconnect and the absolute deadline still verify access. The backend remains authoritative for every permission check.

### Outcomes of a session change

- A cancellation before dispatch leaves the cache untouched. Native `401 INVALID_EMAIL_OR_PASSWORD` uses one message for unknown, locked, inactive and incorrect accounts. This denial and documented pre-issuance validation, origin and rate-limit rejections preserve existing identity. A valid `Retry-After` delays resubmission. Only trusted classifications select local copy. The HTTP client retains request IDs for diagnostics.
- An interrupted connection, timeout, cancellation after possible dispatch, malformed success or uncertain HTTP result may have changed the cookie. Cancel pending work, remove private queries, replace identity with an unverified result and withhold the shell. After uncertain sign-in the user checks the session with GET before submitting again. Retain the email while the page stays mounted.
- Confirmed sign-out or a documented application denial clears private data and replaces the protected route with login. Only `SESSION_EXPIRED` produces an expiration notice. Keep the configured client and theme. Back requires a fresh protected check.
- An uncertain sign-out invalidates the session query and starts a separate GET when observed. The check uses its own signal. A later writer cancels it. A verified active session permits an explicit logout retry with feedback. Confirmed denial finishes the local sign-out. An unavailable check keeps content hidden and offers manual verification.
- A failed ordinary GET has no cookie-changing intent. The guard still blocks access on infrastructure errors as described above. It cannot recover identity discarded after an uncertain POST without a new verified response.

### Browser tabs

The [app subscription](../src/features/auth/sessionSync.ts) uses one origin-scoped BroadcastChannel per mounted Manager. Each installation owns a distinct Manager origin. The only message is the literal `recheck`. Successful or uncertain cookie changes, confirmed private denials and observed changes to a verified session can send it. Known pre-issuance rejections stay local. Never send a reason, user, cookie, token, password or session document.

A receiver immediately discards private work and replaces identity with an unverified result. The active session query checks the Backend after any local writer finishes. An inactive query verifies on next entry. Notices queued together share a read. A newer change cancels an obsolete read. A check started without verified identity cannot echo a notification. The listener, timer and channel are disposed on unmount, including Strict Mode replay.

If BroadcastChannel is unavailable, the visible signed-out page checks again on visibility restoration. Verified pages keep their ordinary focus, reconnect and expiry checks. Back-forward cache restoration triggers reconciliation. There is no storage fallback. Synchronization is best effort across separate tabs and late cookie delivery remains possible. The Backend checks each protected request. See [session delivery](../../orient-system-be/documents/003-session-delivery.md).
