# BE-02 — Verification and acceptance tests

Test behavior, not just types or implementation details. Use existing Vitest, Wrangler test harness, D1 migrations and Access fixtures. Keep tests independent; inject clocks only for pure policy tests and control persisted timestamps for DB boundary tests rather than sleeping for 24 hours. The test-only representative mutation must exercise the same production infrastructure that future adapters will use. No unprotected production demo route.

## Pure unit and contract tests

| Area          | Required behavior                                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Header        | Absent vs malformed vs valid UUID; case normalization; whitespace-only, combined/duplicate and oversized values rejected; no fallback key                                                               |
| Scope         | Stable actor ID, operation and UUID; no client-supplied actor; same user across sessions; distinct users and operation identifiers                                                                      |
| Fingerprint   | Deterministic nested object key order, Unicode text, array order, target IDs, method/operation, canonical query, expected versions, create defaults, omitted vs explicit null, valid zero and false     |
| Invalid input | Nonfinite numbers, unsupported values, cyclic data, ambiguous array undefined, excessive size/depth; safe handling of special object keys; no accidental mutation                                       |
| Result        | Supported success status and exact bounded JSON snapshot; 204 without body; wrong status/body pairs, invalid JSON, multibyte over-limit body, invalid stored data fail closed; no raw arbitrary headers |
| Policy        | Default 24 hours, exact expiry boundary, validated policy bounds, no expiry renewal on replay; any custom retention path is documented and tested                                                       |
| Errors        | Typed missing/invalid key/conflict; known business failures vs unexpected dependency failures; existing application error envelope remains valid                                                        |

Use test-only Hono composition to exercise the opt-in helper and existing error envelope if appropriate. This must not add a callable endpoint to the production application. Confirm existing Access routes do not require the new header and are unaffected by new registry entries.

## Real D1 integration tests

Use the pinned local Wrangler D1 environment and two genuinely independent callers or adapter instances against the same database. A mock can inject a failure around the real DB boundary, but cannot replace the DB or prove atomicity. Use a fixture whose effect is not naturally idempotent (increment a value/version, or create a new row with a server-generated ID). A successful replay must produce the original response, not simply avoid inserting the same primary key.

| ID    | Scenario                                            | Assertions                                                                                                                                                                                                       |
| ----- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DB-01 | Initial success                                     | Exactly one expected effect, one required audit, one completed record; returned status/body matches stored snapshot; TTL correct                                                                                 |
| DB-02 | Sequential retry                                    | Identical response; no additional effect, audit, version/time change or TTL extension                                                                                                                            |
| DB-03 | Same key, different inputs                          | Conflict; try changes to target ID, body, expectedVersion, query; no effects                                                                                                                                     |
| DB-04 | Distinct scope                                      | Other actor/operation does not replay first actor's result; same key can identify independent allowed operation; separate installation isolated                                                                  |
| DB-05 | Replay beats version checks                         | After first commit changes version, or after a later authorized edit/deletion of resource, retry original operation and obtain stored snapshot; no reread substitution                                           |
| DB-06 | Concurrent same key and payload                     | Start overlapping callers with a barrier or controlled preflight; both ultimately see winner's result (or explicit retryable unavailable result recoverable with same key), one effect/audit/record              |
| DB-07 | Concurrent same scope, differing fingerprints       | One winning committed effect, other conflict; repeat with both input orders; no losing audit                                                                                                                     |
| DB-08 | Concurrent distinct keys with same expected version | One valid effect; other receives business conflict without a success record, unless the operation explicitly permits a no-op                                                                                     |
| DB-09 | Failure after early business write                  | Deliberately fail a later statement; no partial mutation, audit or record                                                                                                                                        |
| DB-10 | Guarded zero-row UPDATE after earlier write         | Force a stale version/reference/role; assert earlier write rolls back and no success record/audit persists; a JS error after commit is insufficient                                                              |
| DB-11 | Audit failure                                       | Force existing audit insert to fail; rollback effect and record, successful retry after failure removed                                                                                                          |
| DB-12 | Replay-record insert failure                        | Constraint/trigger failure after mutation/audit; all roll back; verify recovery                                                                                                                                  |
| DB-13 | Definitive failure then retry                       | No completed key for failed business validation; after correcting state, original valid operation may execute once                                                                                               |
| DB-14 | Lost response after commit                          | Inject failure after the actual batch commits, or discard real success response; retry same key; no repeated effect, return original snapshot                                                                    |
| DB-15 | Ambiguous outcome and reconciliation failure        | Simulate unavailable lookup after a dispatched batch; fail closed with retryable error; retry later recovers committed result, never manufacture a new key                                                       |
| DB-16 | No-op success                                       | Explicit valid no-op produces replay record; no artificial resource version/timestamp bump; no duplicate audit; stale precondition is not a no-op                                                                |
| DB-17 | 204 delete-style result                             | Original and replay have empty body and identical success status; independent request IDs                                                                                                                        |
| DB-18 | Corrupt record                                      | Undecodable persisted snapshot never triggers re-execution; safe generic failure                                                                                                                                 |
| DB-19 | Expiry before/at/after boundary                     | Live record wins before expiry; expired record is not replayed; replacement atomic even without scheduled cleanup; no extension                                                                                  |
| DB-20 | Cleanup                                             | Indexed limited deletion, only expired rows, no live loss; multiple invocations safe; bounded backlog handling; concurrent replacement not deleted by stale candidate list                                       |
| DB-21 | Authorization on replay                             | Deny inactive/demoted/expired/revoked actor without exposing body or existence; valid fresh session of same actor may replay                                                                                     |
| DB-22 | Authorization at write                              | Revoke/demote/expire between precheck and write; queued operation guard fails and all effects roll back; role/session checked against DB time                                                                    |
| DB-23 | Authorization after failed batch                    | Recovering a winner's record must not reveal it to a caller whose permission was lost during the race                                                                                                            |
| DB-24 | Scheduled cleanup                                   | Both Access and idempotency tasks run; failure of one does not skip the other; safe logged failures; current DB binding only                                                                                     |
| DB-25 | Security and limits                                 | Bound inputs and snapshots, no injection, no secret/payload/hash leakage in logs; no unprotected live route                                                                                                      |
| DB-26 | Set-based category deletion                         | Test 0, 3 and 128 active members, historical links, deterministic order, versions, timestamps, one category soft deletion, one revision bump, audit and 204 replay. Check the membership and update query plans. |
| DB-27 | Concurrent membership changes                       | Detect additions, equal-count swaps and member version changes even with the same menu revision. Preserve the concurrent state.                                                                                  |
| DB-28 | Incorrect cardinality or late abort                 | Expect 0, 1 or 4 when 3 rows match. Reject a skipped completion after 128 updates and verify rollback of every effect. Trigger work cannot satisfy direct counts.                                                |
| DB-29 | Stale derived dependency                            | Detect a changed active product count despite a current category version.                                                                                                                                        |
| DB-30 | False or NULL postcondition                         | Include incorrect predictions, category and audit triggers. Verify rollback of business, audit, completion and trigger effects. Return a safe service failure.                                                   |
| DB-31 | Original derived projection                         | Replay identical strict CategoryDTO bytes after later membership edits.                                                                                                                                          |
| DB-32 | Invalid plans                                       | Reject negative, fractional, nonfinite, unsafe, excessive and all-zero counts, empty required lists and invalid reasons before dispatch.                                                                         |
| DB-33 | Compiled budgets                                    | Exercise per-statement and aggregate UTF-8 text, bindings and string bytes with generated SQL included. Accept 64 statements and reject 65.                                                                      |
| DB-34 | Set-work boundary                                   | Insert 10,000 products and 10,000 inventory rows in one real D1 batch. Verify persisted counts, one audit and one completion.                                                                                    |
| DB-35 | Typed failures                                      | Distinguish each trusted marker on false or NULL. Undeclared markers, similar messages and unexpected unique violations remain safe service failures.                                                            |
| DB-36 | Reconciliation                                      | A committed different fingerprint supersedes the losing planner's typed rejection.                                                                                                                               |

Assert state directly after each failure; absence of a response is not evidence of rollback. For injected faults, clean up triggers and fixtures with `finally` or test-local isolation. Do not rely on test ordering or a prior test's successful mutation. Simultaneous requests should overlap at the contested boundary, not just run sequentially inside `Promise.all`.

## Migration tests

- Verify the metadata chain from `0004_catalog_name_keys` through `0005_idempotency` and the additive `0006_idempotency_assertions` trigger. Preserve earlier snapshots, triggers and populated replay records. Only the new trigger may differ on upgrade from 0005.
- Fresh local database and upgrade with populated Access and Catalog tables. Preserve users, sessions, audit, product configs, categories, images, menu revision and existing trigger behavior. Assert `PRAGMA foreign_key_check` and relevant uniqueness/index constraints.
- Reapplying migration runner must not reset data, remove protection or fail. Direct SQL invalid records rejected by constraints. No production fixture seeds or persistent scratch rows.
- Existing migration test's snapshot comparisons should remain meaningful with the additional migration. Do not change hard-coded assertions merely to hide a schema mismatch.

## Regression and coverage gate

From `orient-system-be`, after installation if needed:

```sh
pnpm check:static
pnpm coverage
pnpm --silent openapi > /tmp/orient-be02-openapi.json
pnpm bundle
```

This is the existing CI-equivalent gate: `pnpm coverage` runs the entire Vitest suite; running `pnpm check` first would rerun it. Retain `pnpm check` as the normal standalone no-coverage check. Use a temporary output path that is safe on the current platform. Verify the OpenAPI output is valid and existing Access paths/contracts unchanged. If shared staging configuration or entry point changes, also run the established local staging dry-run using the example installation after installing required dependencies, as described in `documents/staging.md`.

Do not reduce existing coverage floors (90% statements, 84% branches, 91% functions, 92% lines and layer-specific rules at the reviewed baseline). Include new production code in measured scope; aim for comprehensive branch coverage of replay/rollback/auth failures, but do not confuse V8 coverage with workerd or SQL behavior. Preserve all existing Access/Catalog regressions. Prior BE-01 CI baseline: 90 backend tests, 95.75% statements, 92.22% branches, 99.38% functions, 97.10% lines. This is a comparison baseline, not an instruction to fake or require the exact same percentages.

Report test counts, measured coverage, migration/constraint tests, unknown-outcome and race tests, bundle and contract output, elapsed times if measured, failed/skipped checks and CI status. The actual PR workflow must be checked after a user-authorized push/PR; local success alone does not establish CI or remote D1 readiness.
