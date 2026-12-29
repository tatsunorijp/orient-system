# Blocking operations

Use the [operations entry point](../src/features/operations/index.ts) for protected business writes with a documented replay contract. Mount one `useBlockingOperation()` in the feature workflow beneath SessionGuard and the configured API and QueryClient providers. All submit paths in that workflow share its gate and one `OperationFeedback`.

The editor owns its draft and presentation. Keep it open during recovery so the user can return to their input. After cancellation, closing the editor may discard the draft. **Keep the workflow mounted across ordinary editor closure and reopening.** A new editor must still show any outstanding review requirement. Mounting the hook inside a conditional editor or keying its owner by the draft would silently discard that protection.

## Consumer example

In this workflow component, the editor calls `save` from its submit handler. The feature supplies validation, a strict synchronous success decoder and a list key built with [privateQuery](state-management.md#private-queries-and-mutations). Keep the decoder independent of the current draft, filters and cache.

```tsx
const client = useQueryClient();
const operation = useBlockingOperation();

function save(draft: Draft) {
  const json = validateDraft(draft);
  if (!json) return;
  operation.submit({
    method: "POST",
    path: "/api/v1/admin/categories",
    json,
    decode: decodeCategoryEnvelope,
    commit: () => {
      void client.invalidateQueries({ queryKey: list.queryKey });
      closeEditor();
    },
  });
}

return (
  <>
    {editing && (
      <Editor
        state={operation.state}
        onSave={save}
        onClose={closeEditor}
        onReviewConfirmed={operation.resolveReconciliation}
      />
    )}
    <OperationFeedback {...operation} />
  </>
);
```

The feature chooses validation messages, query keys, navigation and focus. Use the returned `OperationState` to present documented rejections and review requirements. `WriteAction<T>` associates the decoder with a synchronous `commit(value)` returning `undefined`. DELETE has a parameterless commit. Avoid asynchronous callbacks and delayed cache writes. A replay may return an old snapshot, including an old count. Invalidate affected current-generation lists, details and derived counts. Handle refresh errors as read failures. Never resend a confirmed write to repair the view.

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

In the example, disable Save during review and call `onReviewConfirmed` only after the feature has established that a distinct action is safe. A successful GET or an absent record alone cannot exclude a write that is still in flight. A denial on a later attempt cannot resolve an earlier lost response. Cancel stops local recovery. It makes no claim about rollback. Confirmed session denial retires the operation through auth and lets SessionGuard navigate.

[OperationFeedback](../src/features/operations/OperationFeedback.tsx) uses the existing LoadingModal and Alert. It accepts optional localized loading `title` and `description`. It shows no generic success or business rejection. When Save becomes disabled after cancellation, choose a useful review target in the editor. If both dialogs close together, restore the page trigger or a logical replacement after the commit. Follow the [dialog focus contract](design-system/README.md#focus-and-dismissal).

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

Auth captures the originating generation once via `capturePrivateScope(client)`. It checks access before sending, after awaiting and at synchronous commit. A cookie writer blocks admission. Logout, another login even for the same user, changed identity, role or deadline, a tab recheck and confirmed denial retire the generation. An expired session, changed API client or QueryClient, and unmounting the workflow on navigation or abandonment also end local work. Late settlements lose authority. Keep private request data, keys and results out of browser storage, query keys, mutation caches, history, tab messages and logs.

There is no registry across owners, tabs, releases or reloads. After an abandoned workflow, reload, expiry or incompatible release, reconcile possible effects before another submission. Resource-specific evidence, conflict handling, page correction and real endpoint integration belong to the consuming feature. Access retains its own cookie lifecycle. Multipart and cross-resource recovery require separate contracts.
