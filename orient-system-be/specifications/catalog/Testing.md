# Catalog BE-01 — testing and acceptance

Follow the existing backend testing guide and use the current local D1/Wrangler test harness or extend it narrowly. No external services, production/staging database or R2 required. Use isolated test fixtures with fictional data. A test of a mocked DB does not prove a SQLite constraint.

| Area                 | Required cases                                                                                                                                                                                                                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product              | menu-only, inventory-only, both, neither; duplicate names permitted; trim; nullable fields; reject legacy/unknown/server-owned fields                                                                                                                                                                                       |
| Prices               | null versus 0; negative/fractional/unsafe invalid; sale required for enabled menu even if manually unavailable; disabling preserves prices; purchase never in public DTO                                                                                                                                                    |
| Configurations       | first enable; full/partial patches; omitted nested fields preserved; disabled values retained; invalid null-clearing; malformed empty patch; unit change confirmation; no silent stock reset                                                                                                                                |
| Stock                | six units; unit/pair integers; kg/g/l/ml three decimals; exact scaled conversion including 0.1 and 1.001; negative, excessive precision, nonfinite, overflow rejected; min optional or greater than stock valid                                                                                                             |
| Visibility           | exhaustive combinations of deleted/menu absent or enabled/disabled/manual availability/inventory absent or enabled/disabled/zero or positive; replenishment restores visibility only if manual flag true                                                                                                                    |
| Stock status         | disabled/null, zero, positive at/below minimum, above minimum, null or zero minimum; no false low stock with disabled inventory                                                                                                                                                                                             |
| Category             | accent/case normalization including composed/decomposed Unicode, trimming and nonblank; active duplicate rejected by DB; soft-deleted name reusable; duplicate product names remain allowed; null category valid; nonexistent FK rejected                                                                                   |
| Persistence          | one menu and inventory row per product, valid FK references; restrictive deletion; integer/range checks including raw invalid SQLite values; booleans/enums; quantity divisibility; price nullability; paired image key/URL; size/MIME; positive versions and timestamp chronology; menu singleton key and initial revision |
| Migration            | fresh DB; existing access migrations + existing fictional user/session/audit data upgraded without loss; access triggers still work; journal/snapshots consistent; repeated application through migration runner does not duplicate singleton; no sample catalog data                                                       |
| DTO                  | strict response shapes; null/zero preservation; serialized UTC dates; public shape excludes all sensitive/internal data; admin count and stock status types; empty arrays; query offsets/limits/status/category filters; reorder duplicates and invalid null placement                                                      |
| Deferred write rules | pure validation of merged states now; document atomic cross-table checks, active-reference checks, ordering and idempotency for later phases; do not claim live CRUD/rollback/replay tests pass before endpoints exist                                                                                                      |
| Regression           | existing session/auth security, HTTP behavior, generated OpenAPI access paths, operator tooling and bundle pass unchanged                                                                                                                                                                                                   |

## Coverage

Include new catalog source, contracts and schema in the existing measured scope; inspect `vitest.config.ts`. Preserve thresholds and meaningful assertions; don't exclude catalog files because application layers are deferred. Report actual coverage by existing convention, including any gaps in runtime-only SQLite invariants. Add focused integration tests using the actual migration SQL and local D1. Test constraints directly, including raw SQL where useful; do not rely only on Zod validation for DB guarantees. Test domain pure functions without mocking framework dependencies. No test-only routes in production.

## Commands

From `orient-system-be`, with pinned pnpm and supported Node version:

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm coverage
pnpm --silent openapi
pnpm bundle
```

Generate migrations with `pnpm db:generate` using the repository's Drizzle config. Apply locally using the existing harness or `pnpm db:migrate` only against an explicitly isolated local database; verify both upgrade and fresh migration paths. `pnpm bundle` is the existing Wrangler dry-run, not a deployment. Do not apply migrations remotely. Check that migration generation produces no unintended edits to access tables. Run relevant tests after fixes and report actual pass/fail/skip results.

## Final report

List files changed; explain schema choices and migration sequence; identify domain/DB/contract enforcement and deferred cross-table invariants; report commands and results, coverage and gaps; record discrepancies or assumptions; confirm no new callable catalog routes, no auth regressions observed, no remote operations, no commit/push/deploy. Do not claim verification that was not run. Stop after BE-01.
