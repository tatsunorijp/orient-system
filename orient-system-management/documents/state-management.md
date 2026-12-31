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

The Backend is authoritative for business data. TanStack Query is the sole owner of server state in the Manager. Never mirror results in local state, Context or another store. An editable draft represents user intent and may diverge from the last read. Keep it independent of background updates. The UI owns presentation, selected tabs, filters, pagination, drafts and focus. Preserve these across refreshes where valid. See the [global store decision](decisions.md#client-state-and-forms).

## Server state

Each business feature owns its query keys, resource dependencies and reconciliation decisions. [Operations](blocking-operations.md) coordinates write admission, duplicate protection, explicit idempotent retries and observable outcomes. It knows no business modules and never invalidates queries globally. Auth owns verified access, session generation and private data retirement. TanStack Query owns caching, cancellation and refetching on the installation's QueryClient.

Each QueryClient serves one installation through one configured API client for its lifetime. Private keys rely on this pairing. Never reuse a QueryClient across API origins.

### Resource keys and dependencies

Group queries by resource so one prefix can match all affected variants. Include every identifier, filter, sort and page used by the read. Use narrower keys for individual details when appropriate. Keep HTTP calls and decoders independently testable.

The [Catalog factories](../src/features/catalog/queries/keys.ts) return unscoped keys. Pass them to [privateQuery](#private-queries-and-mutations) on the originating QueryClient. Only Auth adds the private prefix and generation.

```text
["catalog", "categories", "list", { offset: 0, limit: 25 }]
["catalog", "categories", "list", { q: "Café", offset: 10, limit: 10 }]
["catalog", "categories", "detail", id]
```

Use the same [normalized request](../src/features/catalog/api/categories.ts) for the key and GET. Snapshot the filters independently of editable inputs. Trim `q`, omit blank searches and preserve literal interior whitespace, punctuation and case. A nonblank search must have a nonempty normalized key and fit 1000 UTF-16 units. The server matches names only and owns normalization and sorting. Offset defaults to 0 and must be a nonnegative safe integer. Limit defaults to 25 and also supports 10 and 50. The list owns one-based page conversion and correction after a total changes. Detail IDs are canonical lowercase.

The [category list and detail observers](../src/features/catalog/queries/categories.ts) use zero stale time, a fresh read on mount and the standard focus and reconnect checks. They pass the query signal to the configured client. No polling or automatic retries are needed. A new workflow requires a successful current list read before editing. An editor requires its own fresh detail before exposing a draft. Closing it removes that observer. Keep the draft and version pinned across later reads.

Apply valid trimmed search after 300 ms. Clearing is immediate. Reset the page with the search or page size in one update. Do not run an invalid search. A page change can retain pagination controls while loading, but rows always belong to the current key. Correct an offset beyond the end only from a settled, fresh result. A correction strictly decreases the page. Same-key background failures keep known rows and expose a GET-only retry.

[Category invalidation](../src/features/catalog/queries/invalidation.ts) captures the current Auth scope and its private categories prefix before dispatch. Create, edit and delete each cancel that prefix, await cancellation, verify the original scope and invalidate it once with active refetch. This includes every page, search and detail. A fresh missing detail outside write review refreshes just the list prefix. Inactive variants become stale. Configuration, Auth and other features are outside that prefix.

Add product and menu dependencies only when their integrations ship. Creation affects menu order. Updates can change product labels and menu information. Deletion unlinks active products, advances their versions and changes menu order. Future product changes can affect category counts independently of category versions.

The [workflow](blocking-operations.md#refresh-and-reconciliation) must outlive transient editors and tabs. Keep affected IDs or prefixes and the original verified scope outside the draft. The Tabs component keeps hidden panels mounted, so unmount inactive read content or disable its observers. Apply the refresh sequence below once on confirmed success or replay. Preserve the same key and payload during retry recovery.

For reconciliation, conflict review and confirmed local repair, retain the admitted action's refresh descriptor through two distinct events. Refresh once on entry. A delayed write can commit after this read, and a later detail or name search can see a newer snapshot under another key. Refresh once more when the user explicitly resolves the review with current evidence. Never copy inspection data into the main list. Keep the current filters, page size and valid page, correcting an empty final page from the fresh total. A failed refresh offers only a GET retry. A successful read cannot establish the outcome of an uncertain write.

### Session-scoped refresh

Prefer authoritative refetching after writes. Avoid optimistic updates and manual reconstruction by default. Financial changes and critical order transitions require designed and tested conflict handling and rollback before considering optimistic updates. Never replay writes automatically. For each affected resource, [invalidate its private prefix](https://tanstack.com/query/latest/docs/framework/react/guides/query-invalidation). Refetch active eligible queries and leave inactive matches stale until their next eligible access. Preserve unrelated cache entries and in-flight reads. Only Auth retires the entire private cache.

An active query has at least one enabled observer. A hidden tab can still have one. Catalog navigation should unmount unnecessary observers or temporarily disable their reads while keeping the workflow alive. Avoid [permanently disabled queries](https://tanstack.com/query/latest/docs/framework/react/guides/disabling-queries) and `staleTime: "static"` for resources that need refresh. Choose freshness and retry policies per resource. Never automatically retry auth or validation failures.

**Cancel obsolete reads first.** In React Query and Query Core 5.108.9, `invalidateQueries` defaults to refetching active matches with `cancelRefetch: true`. This normally replaces a background fetch with cached data. With no data yet, the running initial request can be reused and its pre-write response accepted. [Explicit cancellation](https://tanstack.com/query/latest/docs/framework/react/guides/query-cancellation) restores the previous query state by default. Pass the query's `AbortSignal` through `privateQuery` to the HTTP transport.

This illustrative feature function takes a resource prefix from [privateQuery](#private-queries-and-mutations) and captures the verified scope at submission. Keep the returned action only for an admitted write. It starts a separate read lifecycle when invoked by the [workflow](blocking-operations.md#consumer-example).

```ts
function prepareRefresh(
  client: QueryClient,
  queryKey: QueryKey,
  report: (error: unknown) => void,
) {
  let scope: ReturnType<typeof capturePrivateScope>;
  try {
    scope = capturePrivateScope(client);
  } catch {
    return; // Auth cannot verify access. Do not submit.
  }

  async function refresh() {
    if (!scope.isCurrent()) return;
    await client.cancelQueries({ queryKey });
    if (!scope.isCurrent()) return;
    await client.invalidateQueries(
      { queryKey, refetchType: "active" },
      { throwOnError: true },
    );
  }

  return () => {
    void refresh().catch((error: unknown) => {
      if (scope.isCurrent() && !(error instanceof CancelledError))
        report(error);
    });
  };
}
```

Use the original client, scope and scoped keys throughout. Recheck access after every await before further action, including error feedback. Never rebuild keys or capture a new generation to finish old work. A retired session discards private data. Leave settlement to Query so a late response cannot recreate removed entries. For multiple dependencies, cancel all matching reads before invalidating the affected prefixes. The [QueryClient](https://tanstack.com/query/latest/docs/framework/react/reference/QueryClient) performs the active refetch as part of invalidation. A second `refetchQueries` call is unnecessary.

Observe query state for loading, background refresh, empty success and read errors. By default individual GET failures need not reject invalidation. The example uses `throwOnError: true` and catches failures for current work. Import `CancelledError` from `@tanstack/react-query`. Paused queries can settle later. See the [integration tests](../src/features/operations/resourceRefresh.test.tsx) for the pinned behavior.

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

Import `privateQuery`, `privateKey` and `runPrivateMutation` from the [auth entry point](../src/features/auth/index.ts). Keep endpoint-specific HTTP calls and decoders in the owning feature. Use a protected component's QueryClient and configured API client. Use `privateKey` to scope a resource prefix without constructing a dummy query. The Auth hook `usePrivateGeneration` observes retirement through the generation signal without creating another session query. Catalog keys its workflow by this generation, installation and role so even an identical same-user sign-in discards drafts, feedback and recovery. The role on `capturePrivateScope` comes from the verified lookup at capture. Pass public filters to both the key factory and the request.

```ts
const options = privateQuery(client, [featureName, "list", filters], (signal) =>
  load(request, filters, signal),
);
const result = useQuery(options);
```

- The helper builds `["private", generation, ...featureKey]`. Include every filter and resource identifier used by the request. Reuse the returned key for targeted updates. Do not include credentials, session tokens, profile documents or sensitive form inputs. Keep the current session and public configuration under their own keys.
- The [lifecycle](../src/features/auth/sessionLifecycle.ts) assigns an in-memory generation per QueryClient. Identity comes only from the session query. A new sign-in, logout, invalidation, cross-tab reconciliation, different ID, role or fixed deadline retires the previous generation, aborts private work and removes private queries. An ordinary profile update with the same identity, role and deadline preserves them. The protected subtree remounts on identity, role or deadline changes.
- Pass the signal to every request. The helpers refuse work without current verified access, while a cookie writer runs or after the deadline. They reject late successes and ignore stale denials, even after a same-user login. For an ordinary protected mutation, await the write inside the sending callback of `runPrivateMutation`. Keep commit synchronous and start any [resource refresh](#session-scoped-refresh) separately. Handle pending state and duplicate submission locally. No private mutation variables or results are retained in TanStack's mutation cache.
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

## Pending Catalog UX refinements

The [post-staging UX specification](../specifications/catalog/Catalog-UX-Refinements.md) records the planned 500 ms remote search debounce, derived form validity/dirty state and proposed fresh-detail editor transition after confirmed create/update. The current 300 ms debounce and existing editor lifecycle above remain authoritative until the refinements are implemented. Preserve captured session scope, authoritative detail reads, resource invalidation and safe write admission.
