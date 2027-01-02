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
["catalog", "products", "list", { categoryId: "uncategorized", status: "menu", offset: 0, limit: 25 }]
["catalog", "products", "detail", id]
["catalog", "menu"]
["catalog", "options"]
["catalog", "preview", imageKey]
```

Use the same [normalized request](../src/features/catalog/api/categories.ts) for the key and GET. Snapshot the filters independently of editable inputs. Trim `q`, omit blank searches and preserve literal interior whitespace, punctuation and case. A nonblank search must have a nonempty normalized key and fit 1000 UTF-16 units for categories or 100 single-line units for products. Product filters combine name, category and status on the server. Omit a filter to include all, use `uncategorized` for an unassigned product and use null for an unassigned editor field. Status is one of `menu`, `not_menu`, `low_stock` or `out_of_stock`. The server matches names only and owns normalization and sorting. Offset defaults to 0 and must be a nonnegative safe integer. Limit defaults to 25 and also supports 10 and 50. The list owns one-based page conversion and correction after a total changes. Detail IDs are canonical lowercase.

The [Catalog dependency map](../src/features/catalog/queries/invalidation.ts) captures nonoverlapping private prefixes. Include all searches, pages and details of an affected resource, even where the row was previously absent.

| Change                          | Invalidate                                      | Reason                                                                                    |
| ------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Category create, edit or delete | Categories, complete options, products and menu | Names and assignments can change. Unlinking can advance product versions.                 |
| Product create, edit or delete  | Products, categories and menu                   | Counts can change independently of category version. Options contain only IDs and labels. |
| Menu order                      | Menu, products and categories                   | Changed positions can advance entity versions. ID and name options stay valid.            |
| Inline availability             | Products and menu                               | Manual availability appears in both views.                                                |
| Media retirement                | Exact private preview                           | The product mutation owns association changes.                                            |
| Verified missing detail         | Visible list prefix or menu snapshot            | Refresh the visible result without reissuing the missing detail.                          |

Keep configuration, Auth and unrelated resources outside these prefixes. The shared options query reads unfiltered 50-row pages in server order, with a 100-page limit and a 30-second traversal deadline. Check the total, exact page lengths and unique IDs before publishing any options. Empty is a valid complete result. Offset reads cannot guarantee snapshot isolation. Detectable drift and exceeded bounds require an explicit GET retry. A missing selection stays in the draft with an error until refreshed or deliberately changed.

### Catalog observers

Only the selected panel subscribes to its list. The menu has one private key for the complete snapshot. Search, state, category, disclosure and the local [ordering draft](blocking-operations.md#menu-ordering) never change that key. The menu filter and editor reuse the snapshot's complete categories in normalized name order. Todos uses the independent paged options query so menu failure cannot disable ordinary catalog maintenance. Assignment alone changes neither an option ID nor its label, so the Manager keeps those options valid on product changes. This narrows the backend handoff's assignment recommendation to the actual option fields.

Cancel every affected prefix under the captured generation before invalidating any of them. Reorder includes every category and product list and detail variant. Active observers fetch fresh data while inactive variants stay invalidated. Recheck the exact snapshot, visible row, version, image association and manual state before an inline action. A failed or paused menu GET disables menu writes and offers read recovery without changing the result of any confirmed write.

The [list and detail hooks](../src/features/catalog/queries/catalog.ts) use private queries with zero stale time, a fresh read on mount, standard focus and reconnect checks, and no polling or automatic error retries. Pass the query signal through to the client. The applied list can still have an observer while its results are hidden during debounce. Unsubscribe the hidden list and inactive options. Share one complete options result between product filter and editor.

- **Search and pagination.** Keep raw input separate from the applied key. Apply a changed, valid, trimmed nonempty name after 500 ms. Clear immediately, omit blank `q` and reset the page with the search or page size in one update. Invalid input disables the query. The list is visible only on the active tab with valid input whose trimmed value matches the applied search. Hide obsolete results during debounce. Placeholder data preserves pagination and focus without borrowing rows from a different key.
- **Verification.** Require a successful fetch since mount, idle fetch state and no explicit invalidation. The list also requires an enabled observer and real data. At zero stale time, `isStale` alone cannot establish invalidation. Wait for the first verified list before enabling entry actions. Show empty or no-match results and correct an excessive page only from a verified total. Each correction moves to a strictly smaller page, down to page 1 for zero results.
- **Detail.** Mount a fresh observer for the selected ID, including read-only inspection. Only verified detail can initialize the editable snapshot and `expectedVersion`. Keep both pinned across later reads. A changed product count alone leaves the version valid. Withhold a new form or make an existing draft read-only while detail is unavailable. Check current query state again before acting because React notifications can lag the cache. Closing removes the detail observer.
- **Read outcomes.** A failed list read may retain safe same-key rows with a stale warning. Show an initial error if none are available. Offer GET-only retry for an unverified idle result. A settled application `404 NOT_FOUND` on detail means missing. When no existing warning or busy operation owns recovery, refresh the list prefix once for that missing result. A transient error or offline pause cannot establish absence.

Use the [feature blocking rules](blocking-operations.md#feature-owned-blocking) for visible fetches, pauses, retries and recovery. Track the current observers separately from the scope of invalidation.

### Private image previews

[PreviewProvider](../src/features/catalog/hooks/previews.tsx) belongs to one mounted Catalog, keyed by installation, Auth generation and role. One IntersectionObserver tracks expanded rows with an image key within 160 px above and below the viewport. Only nearby rows mount a preview query. Collapsing a group, filtering a row away, scrolling out of range or leaving the panel drops that consumer. Without IntersectionObserver, show the unavailable state and skip thumbnail GETs.

[useImagePreview](../src/features/catalog/hooks/useImagePreview.ts) uses `privateQuery` and `catalogKeys.preview(imageKey)`. TanStack Query shares in-flight work and verified Blobs before the four-slot thumbnail limit applies. The editor can start directly or promote a waiting read for the same key. Start the request deadline after admission. Remove canceled waiters immediately. Keep the slot through verification, including closure of a late native bitmap. A failed GET or decode releases the slot without an automatic retry.

Each consumer creates and revokes its own URL. A changed key unmounts the old thumbnail. An authoritative refresh supplies the replacement key or clears the tile. Use infinite stale time and zero inactive retention. When the last observer leaves, the query signal cancels pending work and the cache can discard the bytes. Auth retirement removes private queries and unmounts the provider. Keep image bytes out of persistent storage. Media retirement still invalidates the exact preview key.

### Session-scoped refresh

Prefer authoritative refetching after writes. Avoid optimistic updates and manual reconstruction by default. Financial changes and critical order transitions require designed and tested conflict handling and rollback before considering optimistic updates. Never replay writes automatically. For each affected resource, [invalidate its private prefix](https://tanstack.com/query/latest/docs/framework/react/guides/query-invalidation). Refetch active eligible queries and leave inactive matches stale until their next eligible access. Preserve unrelated cache entries and in-flight reads. Only Auth retires the entire private cache.

An active query has at least one enabled observer. The Tabs component keeps hidden panels mounted. Disable or remove inactive panel observers while keeping the workflow alive. Avoid [permanently disabled queries](https://tanstack.com/query/latest/docs/framework/react/guides/disabling-queries) and `staleTime: "static"` for resources that need refresh. Choose freshness and retry policies per resource. Never automatically retry auth or validation failures.

**Cancel obsolete reads first.** In React Query and Query Core 5.108.9, `invalidateQueries` defaults to refetching active matches with `cancelRefetch: true`. This normally replaces a background fetch with cached data. With no data yet, the running initial request can be reused and its pre-write response accepted. [Explicit cancellation](https://tanstack.com/query/latest/docs/framework/react/guides/query-cancellation) restores the previous query state by default. Pass the query's `AbortSignal` through `privateQuery` to the HTTP transport.

Use the [Catalog implementation](../src/features/catalog/queries/invalidation.ts) as the reference for a session-scoped refresh.

1. Capture the originating QueryClient, verified Auth scope and scoped prefixes before dispatch. Retain them only for an admitted action, independently of the current draft, filter or selection.
2. Cancel affected reads before invalidation. `cancelReads` bounds the wait with the scope signal and its own 15-second deadline. For multiple dependencies cancel all matching reads first. Recheck the original scope after asynchronous boundaries and the active owner, action and editor before applying local results. A failed or retired cancellation cannot authorize a late continuation.
3. Invalidate once with `refetchType: "active"`. The [QueryClient](https://tanstack.com/query/latest/docs/framework/react/reference/QueryClient) starts the refetch. Avoid a duplicate `refetchQueries` call. Let the observers report fetching, pause, failure or success. Do not hold loading for an inactive match or wait for a paused query to reconnect. Leave cache settlement to Query so late responses cannot repopulate retired entries.

On confirmed editor POST or PATCH, the [workflow](../src/features/catalog/hooks/useCatalogWorkflow.ts) starts cancellation and retires the old form and detail observer before invalidation, even for a same-ID edit. After cancellation, invalidate and attach a fresh detail observer for the decoded POST ID or the original, correlated PATCH ID. The existing editor shell can stay mounted. Only the new detail GET supplies fields and version. Historical replay data, pre-write cache and the submitted draft cannot seed the new form. An inline availability change stays on the list. DELETE retires the editor and refreshes the list without reopening detail. Preserve the applied filter, size and valid page.

See [category outcomes](blocking-operations.md#category-outcomes) for which transitions trigger a refresh or require explicit repair, and [resource refresh integration](testing.md#resource-refresh-integration) for the pinned Query behavior.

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

For supported keyed writes use [blocking operations](blocking-operations.md#feature-owned-blocking). The feature workflow owns the in-memory request, synchronous gate and reconciliation obligation across editor lifetimes. The editor owns its draft. Auth exposes `capturePrivateScope(client)` so retries use the same generation and private mutation checks. Its `run` method combines the workflow signal with the generation signal. Only explicit recovery may repeat an uncertain write.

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
