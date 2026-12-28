# BE-03 — Category verification and acceptance

Use the real local Wrangler/D1 harness and current Vitest setup. Add focused pure tests for category policy and mappings as needed, and production-route tests through the actual app/Worker. A mock may inject a transport failure around a real batch, but may not replace SQLite/D1 to prove atomicity. Reuse independent actor/session/fixture helpers from the Access and BE-02 suites. Avoid global state dependencies; restore triggers and singleton state, use unique IDs and run migration tests independently. Preserve all existing BE-01/02 tests, including test-only representative adapters; add production-category coverage rather than replacing those tests.

## HTTP and contract acceptance

| ID | Case | Required result |
| --- | --- | --- |
| CAT-01 | GET list/detail for owner, admin and user; missing/revoked/expired/inactive session | Allowed authenticated reads; existing auth denial otherwise; no key requirement |
| CAT-02 | POST/PATCH/DELETE for owner/admin/user | Only owner/admin allowed, including replay; origin, session, role and no-store headers preserved |
| CAT-03 | Allowed and disallowed preflight/origin, category keyed methods, unrelated Access paths | Exact credentialed Manager origin; key allowed on opted-in mutation routes only; unchanged Access CORS/body limit |
| CAT-04 | Invalid/duplicate/unknown path/query/body fields, invalid UUID, offset/limit strings, blank q, combining-mark-only q, invalid expectedVersion, empty patch, unexpected query, DELETE body | Existing error envelope and defined statuses; no business side effects |
| CAT-05 | Malformed JSON, unsupported media type, over-limit body | Existing 400/415/413 handling and safe response headers; no effects |
| CAT-06 | Missing/malformed/combined/valid key on each mutation | Correct 400 codes; valid UUID accepted and scoped; do not change Access key behavior |
| CAT-07 | OpenAPI contract vs actual responses | Five category operations across two paths alongside unchanged five Access operations, roles/header/query/body schemas, 201/200/204, applicable errors; 204 has no payload; no unimplemented routes |
| CAT-08 | Isolation and production route scope | Independent DB/installations; no client-controlled identity, no test endpoint or unimplemented Products/Media/Menu/public route |

## Reads and normalized search

| ID | Case | Required result |
| --- | --- | --- |
| CAT-09 | Empty DB, populated categories, missing/deleted detail | Exact DTO shape, empty list/count, 404 for missing/deleted, no internal search keys/deletion fields |
| CAT-10 | Active menu/inventory-only/both/neither products, disabled menu, zero stock, soft-deleted and uncategorized products | Product count reflects all and only active assigned products; zero for empty category |
| CAT-11 | Search by name only, mixed case, accent/composed/decomposed Unicode, non-Latin values, literal `%`, `_`, quotes, interior whitespace | Shared normalization and exact substring semantics; no wildcard or SQL injection; filter before pagination |
| CAT-12 | Offset/limit defaults and choices, multiple pages, offset beyond end, filtered empty page | Stable normalized-name/ID ordering, no dependence on sortOrder, exact total independent of page size, correct empty page |
| CAT-13 | Count/page query consistency and indexed relationships | One consistent read snapshot; no N+1; document chosen query plan; check products_by_category usage and honest substring scan behavior |
| CAT-14 | Term present only in description; name match with null or unrelated description; existing seeded categories and edited descriptions | Description-only matches excluded from both page and total; matching names included regardless of description; changing description cannot change search membership; reuse existing normalized_name without migration or backfill |

## Mutations

| ID | Case | Required result |
| --- | --- | --- |
| CAT-15 | Create first and later categories; nullable description; normalized duplicate vs reuse of deleted name | Correct UUID/name/key/description/DTO, version 1, identical timestamps, appended position, one revision advance, one audit+record; active duplicate rejected |
| CAT-16 | Concurrent creates with same normalized name (different keys) and same key/same payload | One active row for name; one effect for same key; correct conflict vs replay, original generated ID/position, no duplicate audit/revision |
| CAT-17 | Concurrent distinct category creates competing for category tail/order revision | Either both valid sequential positions with correct revision or a documented conflict and no partial state; no unguarded tail allocation |
| CAT-18 | PATCH name, description, explicit null, omitted fields, display-only case/accent changes | Correct merged values and normalized name key, version/time once per actual change, no menu order revision change or product writes |
| CAT-19 | PATCH unchanged values vs stale expectedVersion; missing/deleted category | True no-op records 200 with unchanged state/no audit; stale version conflicts even when values equal; 404 for fresh missing/deleted target |
| CAT-20 | PATCH duplicate name and concurrent update/name races | Known name/version conflict; no partial writes/audit/record; valid retry or deliberate new request per policy |
| CAT-21 | Count dependency changes between planning and dispatch, and postcondition drift caused by business/audit trigger | Guard rejects stale derived DTO; rollback if final state disagrees with predicted response; include no-op count guard |
| CAT-22 | DELETE empty category | 204, category soft-deleted, version/time and singleton advanced once, one audit/record, no product changes |
| CAT-23 | DELETE populated category with active menu-enabled, unavailable, out-of-stock, menu-disabled, inventory-only and other products; historical deleted members | Clear all active references; affected versions/time once; append only moved menu-enabled members after existing uncategorized menu tail in prior relative order; preserve non-menu sortOrder and all other fields; historical and unrelated records unchanged |
| CAT-24 | DELETE missing/deleted, stale expectedVersion, concurrent join/leave, equal-count member swap, member version/position/config or destination tail change | Correct 404/409 as defined; no lost update, no partial unlinks; verify actual before/after state and authoritative replay precedence |
| CAT-25 | Large category delete and bound proof representation | Test >16 and at least 128 members; test proof crossing a 64 KiB binding if supported, or demonstrate documented safe rejection. Check no silent truncation, no per-product round trips, budget accounting, single atomic batch |
| CAT-26 | Integer/timestamp boundary and overflow (category/product/order versions or tail/rank arithmetic) | Valid boundary values work; out-of-range or chronology-threatening changes safely rejected with no partial effect |
| CAT-27 | Late failure on each mandatory effect including guarded row-count mismatch, audit insert, postcondition and completion record | Entire batch rolls back including unlinking, versions, order revision, audit and any expired-key replacement; safe retry after repair |

## Idempotency on real category routes

| ID | Case | Required result |
| --- | --- | --- |
| CAT-28 | Replay create, patch (including no-op) and delete | Original status and exact bytes (or empty 204), fresh headers, no new effect/audit/TTL renewal |
| CAT-29 | Retry after later edit, category deletion or product-count change | Replay before resource/version checks; original DTO including historical productCount; no recomputation |
| CAT-30 | Same key/different valid name, description, target or expectedVersion; semantically equivalent create defaults | Conflict for different semantic input; matching normalized request replays; no additional effect; distinguish omitted PATCH values from explicit null |
| CAT-31 | Different authenticated staff, sessions and operations | Independent scopes; same authorized staff in a fresh session can replay; unauthorized staff cannot read saved bodies |
| CAT-32 | Real D1 commit with lost acknowledgement / response, unavailable recovery lookup | Reconcile from authorized primary read or safe 503; retry identical key recovers success without repeating effect; no new key minted |
| CAT-33 | Session expiry, role demotion, revocation before replay or after planning | Deny before disclosure, deny late writes atomically; preserve original auth behavior |
| CAT-34 | Expiry and cleanup, rollback of replacing an expired record | Existing default 24h, no renewal, reuse after expiry per decision 005; rollback leaves previous state, cleanup stays bounded and isolated |
| CAT-35 | Errors and diagnostics | Only known business failures translated after reconciliation; unknown constraints/postconditions/providers fail closed; never log payloads/keys/digests/SQL/credentials |

Control the contested boundary using barriers or injected preflight changes, not just two promises that may execute serially. Exercise race outcomes with the production category adapter and real local D1. Reuse the shared executor's established lower-level coverage rather than reproducing every infrastructure test unnecessarily; demonstrate every critical category-specific effect with direct database assertions.

## Coverage, migration and regression gate

- Maintain V8 include patterns and thresholds: 90% statements, 84% branches, 91% functions, 92% lines overall and existing Access/contract floors. Include all new production category source and relevant scripts in the existing scope. Do not change thresholds or exclude files to pass. Exercise actual Hono app with D1 binding in Node where needed for coverage and run representative bundled Worker paths to prove integration. Coverage is not proof of SQL or remote behavior.
- Reuse existing catalog, migration and idempotency suites. If adding `0007` or later, extend history and snapshot tests without weakening previous assertions; verify `PRAGMA foreign_key_check`, unique/index constraints, old Access triggers, empty assertion storage, replay data and menu revision preservation. No schema change is expected for name-only search. If an unrelated necessary additive migration is justified by BE-03, verify old populated and fresh schemas with the real migration runner.
- Focused tests during development (use actual new file names); `pnpm test:idempotency` for regression. Optional small `test:categories` alias. Reuse compatible installs. Full final gate once: `pnpm check:static`, `pnpm coverage`, `pnpm --silent openapi`, `pnpm bundle`. Validate staging configuration locally as relevant. No real deployment or remote migrations. Record actual test counts, coverage, command outcomes, elapsed time if measured, query plans, migration requirements (if any), known technical limits and remaining staging checks. Baseline is 176 passing tests, not a requirement to preserve the same count.
- In staging later, confirm exact D1 trigger error markers on remote runtime and validate the largest supported representative category delete and normalized search on realistic data. Local success is not a claim of remote readiness.
