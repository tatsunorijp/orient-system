# Blocking operations

Use the [operations entry point](../src/features/operations/index.ts) for protected business writes with a documented replay contract. Mount one `useBlockingOperation()` in the feature workflow beneath SessionGuard and the configured API and QueryClient providers. All submit paths in that workflow share its gate and one `OperationFeedback`.

The editor owns its draft and presentation. Keep it open during recovery so the user can return to their input. After cancellation, closing the editor may discard the draft. **Keep the workflow mounted across ordinary editor closure and reopening.** A new editor must still show any outstanding write restriction. Mounting the hook inside a conditional editor or keying its owner by the draft would silently discard that protection.

Keep the workflow above any tab or route that can change while the same work continues. Keep a separate record of the affected resource prefixes or identifiers and originating scope, independent of the draft. A change in selection, filters or editor lifetime must never redirect an earlier refresh or clear its reconciliation obligation.

## Consumer example

This example shows admission and the initial refresh for a create. The feature supplies validation, a synchronous decoder independent of the draft and cache, and [prepareRefresh](state-management.md#session-scoped-refresh). Capture the collection prefix and verified scope together before submission. Only an admitted action may replace the workflow's pending refresh. See [Category outcomes](#category-outcomes) for the specific release rules.

```tsx
const client = useQueryClient();
const operation = useBlockingOperation();
const { state } = operation;
const pending = useRef<(() => void) | undefined>(undefined);

function save(draft: Draft) {
  const json = validateDraft(draft);
  if (!json) return;
  const prefix = collectionQuery(client).queryKey;
  const refresh = prepareRefresh(client, prefix, reportReadError);
  if (!refresh) return;

  const admitted = operation.submit({
    method: "POST",
    path: "/api/v1/admin/categories",
    json,
    decode: decodeCategoryEnvelope,
    commit: (saved) => {
      refresh();
      openFreshDetail(saved.id);
    },
  });
  if (admitted) {
    pending.current = refresh;
    setAction({ intent: json, refresh });
  }
}

useEffect(() => {
  if (state.phase === "pending" || state.phase === "recovery") return;
  const refresh = pending.current;
  pending.current = undefined;
  if (
    state.phase === "needsReconciliation" ||
    (state.phase === "rejected" && state.code === "CATALOG_CONFLICT") ||
    (state.phase === "succeeded" && state.commitFailed)
  )
    refresh?.();
}, [state]);
```

`WriteAction<T>` pairs a decoder with a synchronous `commit(value)` returning `undefined`. DELETE has a parameterless commit. The example illustrates the initial refresh. For an editor with an active detail observer, coordinate the new read with [observer retirement](state-management.md#resource-keys-and-dependencies). The effect consumes the pending entry once, even if the alert is later dismissed. During recovery the admitted action still holds the same refresh and the intended fields. Clear that context on completion or retirement.

## Refresh and reconciliation

- **Confirmed create, update, delete or replay.** Invalidate every [affected resource](state-management.md#resource-keys-and-dependencies), including details, list variants and derived counts. Refetch active matches and mark inactive ones stale. A replay can return the original historical snapshot. Never use it to replace newer cache data.
- **Uncertain attempt.** During `recovery` keep the original key and immutable request. Further ambiguous attempts stay in the same recovery without repeated refresh. A timeout, abort or lost response leaves the server outcome unknown.
- **Reconciliation.** On cancellation, abandonment of recovery, expiry, key conflict or another transition to `needsReconciliation`, start a targeted refresh under the original verified scope. Preserve the obligation across editor and tab changes. The feature decides when a distinct action is safe. Neither a successful GET nor a missing record establishes rollback.
- **Definitive rejection.** Refresh affected resources for `VERSION_CONFLICT`, `CATALOG_CONFLICT`, `NOT_FOUND` and other conflicts that indicate changed state under the endpoint contract. Preserve the draft for review. Skip refresh for local validation, proven pre-dispatch failure, blocked duplicates and definitive validation failures unrelated to server changes. A rejection after uncertainty still requires reconciliation. Leave permission and session handling with Auth. Retirement discards private data and stops obsolete refresh work.
- **Explicit resolution.** The entry refresh may precede a delayed commit. When the user accepts sufficient current evidence, check the original workflow, action and session. Consume the action synchronously so a second callback cannot resolve it again. Complete the review and start one more [scoped refresh](state-management.md#session-scoped-refresh) using that action's original descriptor. In Catalog only confirmed local repair permits this completion step. Opening, closing or repeating an inspection never triggers this completion refresh.

**A confirmed write stays confirmed if the read fails.** End blocking feedback when the write settles. Show background progress and a read-specific failure through query state, retaining safe last-known data with a stale indication. Retry the read with the current query's `refetch()`. Never call `submit` or `retry` to repair a view. Handle asynchronous errors under the [original scope](state-management.md#session-scoped-refresh) and suppress feedback for a departed owner. Keep synchronous commit exceptions distinct from read failures.

## Category outcomes

The [Catalog workflow](../src/features/catalog/hooks/useCategoryWorkflow.ts) owns one coordinator above tab content and dialogs. Capture the admitted action, target, original scope and affected categories independently of the draft. Recheck the live role, editor identity and query status at dispatch. An edit or deletion requires a settled, valid detail with the captured version. Confirm deletion using the persisted name and version, even if the draft changed.

- **Confirmed success.** The decoded creation ID or original PATCH ID selects the [fresh editor](state-management.md#resource-keys-and-dependencies). Show one success Toast. DELETE closes the editor and returns focus to search. Retry failed reads with GET only.
- **Correctable rejection.** Preserve the draft. A duplicate name focuses the field and refreshes categories. Other input errors permit correction. Forbidden access blocks submission during an exact Auth session recheck. CSRF errors point to access configuration.
- **Definitive conflict.** A trusted first rejection with `VERSION_CONFLICT`, `CATALOG_CONFLICT` or `NOT_FOUND`, or a verified changed version or missing detail, blocks writes for the surviving workflow. Show the stale warning in the editor and above the table. Keep the draft and its version. Block Save, Delete and pending confirmation callbacks. The warning persists after closing. After a deliberate reload, fresh authorized reads and reopening can start a distinct edit. There is no version adoption or automatic reload.
- **Uncertain delivery.** While eligible, only an explicit retry can resend the exact request with its original key. Cancellation, expiry, key conflict or rejection after ambiguity leaves `needsReconciliation`. Refresh the original resources once and keep the uncertainty warning. Search, pagination and read-only details remain available. A matching name, newer version, missing row or successful GET cannot identify the author or exclude delayed delivery. Catalog offers no acknowledgment that clears this block. Never call `resolveReconciliation()` for these outcomes.
- **Confirmed local failure.** Capture the decoded target before the local transition. If the coordinator reports `succeeded` with `commitFailed`, refresh on entry and offer explicit GET-only verification. Verify the original detail for create or edit, or a current collection read for deletion. Check the original action, editor and scope across awaits. An unavailable, canceled or obsolete verification leaves writes blocked. Only successful verification can complete that action once, release its protection and start the final scoped refresh.

Recovery is memory-only. Leaving the workflow or reloading loses the request and its in-memory block. Neither event proves an uncertain write failed. Check possible effects against fresh data before considering any distinct write. There is no durable recovery or operation-status lookup.

## Public actions and outcomes

`submit(action)` returns an admission boolean immediately. A true result reserves the workflow, including during serialization. Check the state for the eventual outcome. A false result leaves the action unsent. No duplicate is queued. `retry()` returns true only when it starts another attempt. Use the controls from the current render. A delayed review or dialog callback cannot resolve a later operation.

| Phase                 | Meaning and next action                                                                                                                                                                                                                                                                                    |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ready`               | A verified owner may submit a new action.                                                                                                                                                                                                                                                                  |
| `pending`             | One bounded attempt is in progress. Further submit, retry and cancel requests have no effect. Loading blocks the underlying screen.                                                                                                                                                                        |
| `localFailure`        | Preparation failed before dispatch, for example during serialization or secure UUID generation. Dismiss the local alert and correct the problem.                                                                                                                                                           |
| `rejected`            | A documented status and code in a valid application envelope rejected the first attempt. Use `code`, `status` and `requestId` for local feedback and diagnostics. Review a version conflict against fresh data. Never substitute the latest version automatically. A corrected action is a new submission. |
| `succeeded`           | The expected status and decoded result were accepted and the current owner invoked commit once. A thrown callback sets `commitFailed`. The write remains confirmed. Repair the local view and explicitly resolve before another action.                                                                    |
| `recovery`            | The outcome is unknown. Only explicit `retry()` when `canRetry` is true can resend the same logical request. `cancel()`, Close and Escape discard replay data and enter `needsReconciliation`.                                                                                                             |
| `needsReconciliation` | Cancellation, expiry, a key conflict or a rejection after uncertainty prevents replay and ordinary submission. Dismissing the notice leaves the obligation in place. Call `resolveReconciliation()` only when a resource-specific review establishes that a new action is safe. Otherwise stay blocked.    |

Disable Save during review. Use `resolveReconciliation()` for verified explicit completion of uncertainty or local repair. A definitive conflict needs only the feature's review gate. A later denial cannot settle a lost response. Confirmed session denial retires the operation through Auth and lets SessionGuard navigate.

[OperationFeedback](../src/features/operations/OperationFeedback.tsx) uses the existing LoadingModal and Alert. It accepts optional localized loading `title` and `description`. It shows no generic success or business rejection. When Save becomes disabled after cancellation, restore focus to an available editor control. If both dialogs close together, restore the page trigger or a logical replacement after the commit. Follow the [dialog focus contract](design-system/README.md#focus-and-dismissal).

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

Auth captures the originating generation once via `capturePrivateScope(client)`. It checks access before sending, after awaiting and at synchronous commit. A cookie writer blocks admission. Logout, another login even for the same user, changed identity, role or deadline, a tab recheck and confirmed denial retire the generation. An expired session, changed API client or QueryClient, and unmounting the workflow on abandonment also end local work. Late settlements lose authority. Keep private request data, keys and results out of browser storage, query keys, mutation caches, history, tab messages and logs.

Recovery is memory-only. True workflow abandonment, reload or an incompatible release can lose the request and the knowledge of an outstanding review. On return, refresh potentially affected resources under verified access and reconcile possible effects before a distinct submission. Never resume the old action with a new scope. There is no persistent recovery, navigation blocker or registry across owners or browser tabs. Resource-specific evidence, conflict handling, page correction and real endpoint integration belong to the consuming feature. Access retains its own cookie lifecycle. Multipart and cross-resource recovery require separate contracts.
