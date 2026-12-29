# FE-02 — Operation lifecycle verification

Use existing Vitest, React Testing Library and Playwright. Prefer deterministic deferred promises, injected/fake clocks for pure timing tests and observable outcomes; use the actual HTTP client, auth helpers, QueryClient and React dialogs for integration. Do not fake the server's durability guarantee: simulated responses test client behavior, existing BE-02/03 D1 tests prove backend behavior. Real full-stack integration belongs to FE-04/staging. Reuse fixtures and test utilities; no production test routes or full-page Storybook scenarios.

## Acceptance matrix

| ID    | Required evidence                                                                                                                                                                                                                                                                                               |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OP-01 | New action gets one valid cryptographic UUID; duplicate synchronous submits admit one operation, no queue or key churn. A genuinely new action after resolution gets a different key even for identical input.                                                                                                  |
| OP-02 | Keyed POST/PATCH/DELETE sends exactly one Idempotency-Key. DELETE has no body and retains expectedVersion query. GET, Access and non-opted-in calls remain unchanged. Reject unsupported method/route/header combinations before fetch.                                                                         |
| OP-03 | Mutation of original draft, nested input, query arrays, route/expectedVersion or defaults after submission cannot alter the prepared request or decoder/status on retry. Invalid serialization fails before dispatch.                                                                                           |
| OP-04 | 201/200 strict decoder and 204 empty success only; unexpected 2xx, nonempty 204, missing/invalid response and body-read failure are uncertain. Existing auth/client decoder tests stay green.                                                                                                                   |
| OP-05 | Network failure, 503, timeout before response and during body reading settle loading, preserve retry descriptor, and offer explicit retry. Transport that ignores abort cannot hang waiting or commit a late success.                                                                                           |
| OP-06 | Two or more explicit retries use identical key, method, path, query, body and contract; each has a fresh attempt controller; no automatic retries on reconnect, focus, timeout, rerender or errors.                                                                                                             |
| OP-07 | Retry eligibility checks original deadline at admission; elapsed window, exact boundary, backwards/uncertain clock and suspension prohibit unsafe retry. Retry never renews the window.                                                                                                                         |
| OP-08 | First-attempt documented definitive rejection (422, 404, role/origin denial, name/version/catalog conflict, invalid/missing key) yields typed caller feedback, not a blind retry; mismatching status/code or malformed envelope is not definitive. Use actual documented error pairs.                           |
| OP-09 | IDEMPOTENCY_CONFLICT never rekeys; expose reconciliation. A later rejection after prior uncertain dispatch cannot incorrectly erase the earlier unknown outcome.                                                                                                                                                |
| OP-10 | Cancel/X/Escape in recovery returns to the previous screen with reconciliation required. Preserve caller draft; block ordinary resubmission of the unresolved logical action until explicitly resolved. No cancellation success claim or server rollback claim.                                                 |
| OP-11 | Reconciliation failure/unknown stays unresolved; explicit caller resolution may start a distinct action. A generic successful read or absent record is not automatically proof that the previous in-flight request did not commit.                                                                              |
| OP-12 | Refuse unverified/expired session or in-progress cookie writer before send; scope captured at first admission, not recaptured on retry.                                                                                                                                                                         |
| OP-13 | Logout, same-user login, different identity, role or expiry change, session denial and cross-tab reconciliation retire the old generation while pending and while awaiting retry; abort, discard and prevent stale success, error, retry, toast and cache commit. Existing auth navigation remains responsible. |
| OP-14 | Workflow abandonment, app teardown and Strict Mode: release listeners, timers, locks, payload references and overlays; no effect-started write; independent owners/QueryClients remain isolated. A transport resolving after retirement cannot affect a newer attempt.                                          |
| OP-15 | Confirmed success commits synchronously once to current scope only. Invalidation/read failure or consumer callback error after known success does not resend or misrepresent server outcome. Historical replay is not assumed to be newest resource state.                                                      |
| OP-16 | Browser: actual React editor/confirmation + LoadingModal blocks pointer, keyboard, Escape and backdrop; immediate pending state, no double submission. Existing LoadingModal light/dark/responsive/focus tests remain green.                                                                                    |
| OP-17 | Browser: timed-out/uncertain operation transitions to Alert, retry -> loading -> confirmed success; cancel -> previous screen, accessible focus and preserved input. Retry button is disabled/absent when expired or retired; no two active feedback overlays.                                                  |
| OP-18 | Browser: close/unmount on session retirement, simultaneous editor/loading closure and useful caller-owned focus; no orphaned dialogs, scroll lock, late feedback or stuck pending. No change to login/logout and account behavior.                                                                              |
| OP-19 | Privacy: no key, payload, auth data, error body or private results in persistent storage, history, BroadcastChannel, query keys, logs, mutation cache or service workers. No arbitrary headers, origin relaxation, unkeyed fallback or new dependencies.                                                        |
| OP-20 | Permanent consumer guidance and public exports documented; no feature routes, product/media work or fake business logic; full CI-equivalent gate complete with actual evidence.                                                                                                                                 |

## Cache acceptance cases

Run `pnpm test src/features/operations/resourceRefresh.test.tsx`. Use the permanent [CACHE-01 through CACHE-06 verification guide](../../documents/testing.md#resource-refresh-integration) for expected observations and the [consumer contract](../../documents/blocking-operations.md#refresh-and-reconciliation) for outcome selection.

Cover targeted success and replay, recovery cancellation and expiry, initial and background read races, same-user session replacement, failed refresh with GET-only retry and selective conflict handling. Keep the initial-read control against pinned Query 5.108.9 and the original failed-read regression. Use real query cancellation and invalidation. No production feature or browser route is needed.

## Verification workflow

Use the pinned Node/pnpm/Playwright versions in the repository and reuse compatible installs. The Manager does not need a running backend for FE-02. Run relevant focused tests while implementing; test pure transitions independently, then integration against the real transport/auth seam and finally actual UI in the existing loopback browser fixture. Rebuild affected Storybook/Manager builds before browser tests. Use deferred caller updates instead of arbitrary sleeps. Keep actual transport failure and user behavior assertions, no weakened checks to pass CI.

From `orient-system-management`:

```sh
pnpm check
pnpm build
pnpm build:storybook
# Only if the pinned Chromium headless shell is missing or incompatible:
# pnpm exec playwright install --only-shell chromium
pnpm test:e2e
```

`pnpm check` already executes Vitest. Do not repeat the full ordinary suite immediately. Preserve existing Playwright flags and security settings; report any local launch restriction or workaround and do not equate it with normal CI. If production/staging configuration is modified for a justified defect, also run the existing example staging dry-run. Do not deploy. No independent backend verification required for a Manager-only change, but verify applicable remote CI for the actual final PR SHA after user publication. Do not claim frontend coverage percentages unless measured; report actual test counts, failures/skips and build results. Keep accepted limitations explicit.
