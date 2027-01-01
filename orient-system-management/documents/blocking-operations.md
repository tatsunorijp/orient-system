# Blocking operations

Use the [operations entry point](../src/features/operations/index.ts) for protected business writes with a documented replay contract. Mount one `useBlockingOperation()` in the feature workflow beneath SessionGuard and the configured API and QueryClient providers. All submit paths in that workflow share its gate and one `OperationFeedback`.

The editor owns its draft and presentation. Keep it open during recovery so the user can return to their input. After cancellation, closing the editor may discard the draft. **Keep the workflow mounted across ordinary editor closure and reopening.** A new editor must still show any outstanding write restriction. Mounting the hook inside a conditional editor or keying its owner by the draft would silently discard that protection.

Keep the workflow above any tab or route that can change while the same work continues. Keep a separate record of the affected resource prefixes or identifiers and originating scope, independent of the draft. A change in selection, filters or editor lifetime must never redirect an earlier refresh or clear its reconciliation obligation.

## Feature-owned blocking

**Mutation completion and UI completion are separate.** [Operations](../src/features/operations/useBlockingOperation.ts) accepts the decoded response under the original verified scope, calls synchronous `commit(value)` once and publishes `succeeded`. DELETE uses a parameterless commit. Return `undefined` from commit. Start the view transition there and leave GET settlement to TanStack Query. An ordinary success releases the prepared write and its timers immediately. A thrown commit still records success with `commitFailed` and retains a repair obligation.

The [Catalog workflow](../src/features/catalog/hooks/useCategoryWorkflow.ts) keeps the screen blocked independently of that release. [OperationFeedback](../src/features/operations/OperationFeedback.tsx) renders one [LoadingModal](design-system/README.md#loading-modal) when the operation is `pending` or the optional `blocking` prop is true. Otherwise it can show a local-failure, recovery or reconciliation Alert. The feature supplies success and business rejection feedback.

```tsx
<OperationFeedback {...workflow.operation} blocking={workflow.loading} />
```

| Work              | When Catalog shows loading                                                                                                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Visible list      | While fetching the initial page, applied search or clear, page or size change, corrected page, retry or refresh. Include focus and reconnect refetches even with cached rows or an editor open.                                                                                |
| Open detail       | While fetching an edit or view, retrying, or rechecking the current target, including behind delete confirmation. Include the handoff to a visible list refresh for a newly missing detail.                                                                                    |
| Write and refresh | From the admitted pending attempt, including an explicit replay, through successful handoff to the [authoritative reads](state-management.md#session-scoped-refresh). Keep the same modal open until the last relevant fetch settles or pauses, including any page correction. |
| Confirmed repair  | During explicit verification and the successful transition back to the refreshed view. An unsuccessful verification returns to a protected, retryable repair state.                                                                                                            |

Bridge the render between synchronous success and observer updates, including retirement of the old form and bounded cancellation. A fast detail and slow list, or the reverse, must never expose a gap, a second loading dialog or an early Toast. Keep the editor shell under loading when already mounted. Defer a newly needed shell until it can open without covering loading. Guard open, close and submit callbacks throughout the transition.

**Outside the loading decision.** Typing, the debounce interval, invalid input, local validation, opening a blank form or confirmation, idle results, cache invalidation alone and offline pauses do not start loading. Exclude hidden or obsolete keys, inactive panels, unrelated requests, configuration and Auth checks. For [visible observers](state-management.md#catalog-observers), use `isFetching`. A paused query can still be `isPending`. Avoid global fetching counters, inline progress indicators and duplicate transition statuses. A recovery Alert or write restriction can still prevent submission when loading is absent.

## Refresh and reconciliation

- **Read timeout, cancellation or failure.** A settled or canceled read no longer holds the modal open. Ignore obsolete results. If the current read failed, retain safe same-key rows with a stale warning and protect unverified detail. Offer the affected GET's `refetch()` for a retryable read error. A confirmed write stays successful, even if its detail is missing or its list fails. Never retry the write to fix a view.
- **Offline pause.** Show the offline status without waiting behind a modal for connectivity. A paused detail cannot authorize a write. Resumed visible reads block again while fetching. Reconnection never sends a write.
- **Uncertain write.** On timeout, network loss or an untrusted response, keep the original immutable request in recovery while eligible. Use the Alert for explicit retry or cancellation. Do not refresh on every ambiguous attempt. Cancellation of recovery discards replay capability, with no guarantee that the server stopped.
- **Targeted refresh.** Refresh [affected resources](state-management.md#resource-keys-and-dependencies) once on confirmed success or replay. Also refresh on entry to unresolved reconciliation, a definitive resource conflict or a synchronous commit failure. Preserve the original descriptor across retries and dismissals. Skip refresh on local validation, proven pre-dispatch failure, blocked duplicates and unrelated validation errors. Visible refetches follow the same loading rules regardless of trigger.

## Category outcomes

[Catalog](../src/features/catalog/hooks/useCategoryWorkflow.ts) checks the live role, original scope, editor and action identity, permission to write and current blocking state at admission. Only an admitted action may replace the captured intent and affected resources.

- **Confirmed success.** POST selects the decoded ID and PATCH keeps the correlated original ID. Replace the form in Edit mode using [fresh detail](state-management.md#session-scoped-refresh). DELETE closes the editor and returns focus to search after loading. Show one [floating Toast](design-system/README.md#floating-success-toast) when uncovered, including when follow-up reads fail or pause.
- **Correctable rejection.** Keep the draft. A duplicate name focuses the field and refreshes categories. Other input errors permit correction. `FORBIDDEN` blocks resubmission during an exact Auth session recheck. `CSRF_INVALID` points to access configuration.
- **Definitive conflict.** A trusted first rejection with `VERSION_CONFLICT`, `CATALOG_CONFLICT` or `NOT_FOUND`, or a verified changed version or missing detail in an edit, blocks writes for the surviving workflow. Preserve the draft and version. Show the stale warning in the editor and above the table. The table warning persists after closing. Allow inspection. A deliberate reload, fresh authorized reads and reopening allow a distinct edit. There is no version adoption or automatic reload.
- **Unknown outcome.** Cancellation, expiry, key conflict or rejection after ambiguity leaves `needsReconciliation`. Keep the distinct uncertainty warning and block further writes across editor, selection, search, pagination and tab changes. A matching name, newer version, missing record or successful GET cannot establish authorship or rule out delayed delivery. Catalog never calls `resolveReconciliation()` for uncertainty. Read-only inspection remains available.
- **Confirmed local failure.** Capture the confirmed target before starting the transition. A thrown commit sets `commitFailed`. A later failure or timeout while canceling obsolete reads leaves Operations successful and sets a feature repair error. Both require explicit GET-only repair. Neither path permits a new mutation. An ordinary failed GET needs only a read retry.

For repair, cancel the exact verification query with a separate deadline and check connectivity before fetching. Verify the original detail for create or edit, or the default collection for delete. Require a new successful, idle, non-invalidated result with an increased data update count under the same owner, editor, action and scope. Offline, canceled, failed or obsolete verification cannot release the protection. Guard duplicate callbacks. Only successful verification can consume that known action, resolve its local obligation and start the final scoped refresh. An inspection never completes repair.

### Delete confirmation

[DeleteConfirmation](../src/features/catalog/components/CategoryEditor.tsx) captures the persisted name, ID and version. Opening it sends no request. Cancel, Close and Escape return to the unchanged draft when uncovered. Explain that associated products become uncategorized and remain active.

1. Offer Delete only for the original ID and version with verified detail, write access and no blocking work. Recheck the live private query at dispatch. Require success, `fetchStatus === "idle"`, `isInvalidated === false` and the pinned version. Do the same for PATCH.
2. While rechecking, keep the confirmation under loading and withdraw its destructive action. A recoverable idle error or invalidation offers GET retry in the confirmation. A pause shows offline feedback. Re-enable Delete only after the same target and version verify again. A changed version or trusted absence keeps the stale protection.
3. On confirm, dismiss only if `submit` admits the action. A refused submission leaves the confirmation open. Ignore callbacks from a dismissed, replaced or temporarily unavailable action. Send one keyed DELETE with the original `expectedVersion` and no body. Admission closes the confirmation. Only successful deletion takes the editor back to the list.

## Public actions and outcomes

`submit(action)` returns an admission boolean immediately. A true result reserves the workflow, including during serialization. Check the state for the eventual outcome. A false result leaves the action unsent. No duplicate is queued. `retry()` returns true only when it starts another attempt. Use the controls from the current render. A delayed review or dialog callback cannot resolve a later operation.

| Phase                 | Meaning and next action                                                                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ready`               | An authorized workflow may submit a new action.                                                                                                                                                                                                  |
| `pending`             | One bounded attempt is in progress. Further submit, retry and cancel requests have no effect. Loading blocks the underlying screen.                                                                                                              |
| `localFailure`        | Preparation failed before dispatch, for example during serialization or secure UUID generation. Dismiss the local alert and correct the problem.                                                                                                 |
| `rejected`            | A documented status and code in a valid application envelope rejected the first attempt. Use `code`, `status` and `requestId` for local feedback and diagnostics. Respect feature conflict restrictions. A corrected action is a new submission. |
| `succeeded`           | The write is confirmed and commit ran once. Normal success releases the coordinator while the feature can still be loading. A thrown commit sets `commitFailed` and requires explicit repair before another action.                              |
| `recovery`            | The outcome is unknown. Only explicit `retry()` when `canRetry` is true can resend the same logical request. `cancel()`, Close and Escape discard replay data and enter `needsReconciliation`.                                                   |
| `needsReconciliation` | Cancellation, expiry, a key conflict or a rejection after uncertainty prevents replay and ordinary submission. Dismissing the notice leaves the obligation in place. Catalog keeps this state until retirement.                                  |

The generic coordinator exposes `resolveReconciliation()` for features with an explicit safe completion rule. Apply the [category restrictions](#category-outcomes) before using it. A later rejection cannot settle a lost response. A confirmed session denial retires the operation through Auth and lets SessionGuard navigate.

Use optional localized loading `title` and `description` on OperationFeedback. When an action disappears or becomes disabled, follow the [dialog focus contract](design-system/README.md#focus-and-dismissal).

## Transport and lifetime

The [API client's](../src/shared/api/client.ts) opt-in `prepareWrite` validates the [keyed contracts](../src/shared/api/keyed.ts). It serializes once and returns a frozen method and `send(signal)` with a private URL, body, decoder, timeout, fixed success status and one Web Crypto UUID v4. The hook handles preparation and dispatch. Feature code should not keep a separate sender. Never put credentials or session data in a draft. The browser supplies cookies and Origin. Callers cannot supply headers or keys.

| Method | Path and input                                                     | Required success                                      |
| ------ | ------------------------------------------------------------------ | ----------------------------------------------------- |
| POST   | `/api/v1/admin/categories` with JSON only                          | 201 and a valid JSON document                         |
| PATCH  | Same collection plus `/{id}` with JSON including `expectedVersion` | 200 and a valid JSON document                         |
| DELETE | Same item path with one `expectedVersion` query value and no body  | 204 with empty content, declared by `decode: "empty"` |

The transport allowlist checks the method, exact path, resource ID, body and query placement, version and success contract before generating a key or fetching. Item paths must match [category preflight](../../orient-system-be/apps/api/src/modules/catalog/presentation/routes.ts) for the browser to send `Idempotency-Key`. The [Catalog ID schema](../../orient-system-be/packages/contracts/catalog.ts) validates before lowercasing. Zod 4.6.7 accepts versions 1–8 with variant digit 8, 9, A or B in either case, Nil and lowercase Max. Access accepts Max in either case. Generated keys always require UUID v4.

The feature validates allowed fields and semantics against the [backend contract](../../orient-system-be/documents/API-Contract.md#categories). A decoder returns `undefined` for invalid JSON shapes. Unexpected success status, malformed data, interrupted body reads, network loss, timeout, 503 and unrecognized errors all leave the result uncertain. Only a closed application error envelope with a UUID request ID, matching the header when present, and a documented method/status/code combination can establish a rejection. Raw messages never select copy.

The existing transport bounds fetch and body reads at 15 seconds by default. Supply a positive integer `timeoutMs` on the action when a different deadline is warranted. Each attempt gets a fresh signal. A valid Retry-After on 503 or 429 delays availability. Timers only update eligibility or retire work. No write runs on reconnect, focus, render or expiry.

The [server](../../orient-system-be/documents/005-idempotency.md#retention-and-maintenance) retains completed results for 24 hours after completion within the installation, staff profile, versioned operation and key. The Manager stops replay **23 hours 59 minutes after the first possible dispatch**, allowing one minute for transit. Retries never extend this deadline. Check both wall and monotonic elapsed time at admission. Use the longer elapsed time for expiry and the shorter for cooldown. Backward readings, non-finite time, more than a minute of disagreement or a cooldown beyond the window require review.

The hook keeps one coordinator in React state across renders. A local preparation failure, definitive rejection or success with a completed commit releases timers and the session listener immediately. Feedback remains available. Only pending work and eligible recovery retain the prepared write. Unresolved reconciliation and a failed local commit retain the session guard until resolution or retirement.

Auth captures the originating generation once via `capturePrivateScope(client)`. It checks access before sending, after awaiting and at synchronous commit. A cookie writer blocks admission. Logout, another login even for the same user, changed identity, role or deadline, a tab recheck and confirmed denial retire the generation. An expired session, changed API client or QueryClient, and unmounting the workflow on abandonment also end local work. Late settlements lose authority. Keep private request data, idempotency keys and results out of browser storage, query keys, mutation caches, history, tab messages and logs.

Recovery is memory-only. True workflow abandonment, reload or an incompatible release can lose the request and the knowledge of an outstanding review. On return, refresh potentially affected resources under verified access and reconcile possible effects before a distinct submission. Reloading cannot prove that a write failed. Never resume the old action with a new scope. There is no operation-status lookup, persistent recovery, navigation blocker or registry across owners or browser tabs. Resource-specific evidence, conflict handling, page correction and real endpoint integration belong to the consuming feature. Access retains its own cookie lifecycle. Multipart and cross-resource recovery require separate contracts.
