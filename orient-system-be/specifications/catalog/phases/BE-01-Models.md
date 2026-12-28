# BE-01 — Models & Persistence

## Objective

Establish a tested catalog foundation that future use cases can build on without altering access behavior or introducing unprotected mutations. Deliver strict TypeScript domain models, pure business rules, Zod contracts, Drizzle schema, and additive D1 migrations.

## Required reading

- Repository root `AGENTS.md` and `orient-system-be/AGENTS.md`.
- [Catalog overview](../README.md), [Models](../Models.md), [Contracts](../Contracts.md), [Testing](../Testing.md).
- Existing `packages/database/schema.ts`, `drizzle.config.ts`, `packages/database/migrations/` (including journal/snapshots), `packages/contracts/access.ts`, `packages/contracts/openapi.ts`, `packages/contracts/errors.ts`, `apps/api/src/app.ts`, and the existing test/coverage conventions.
- `documents/testing.md` and relevant `documents/API-Contract.md` sections. Read older general catalog proposals only when resolving context; the current feature decisions take precedence.

## Work sequence

1. Inspect the working tree and existing migrations/test harness. Identify the current contract and architecture boundaries. Do not reset user changes.
2. Add catalog domain types and pure, framework-independent functions for normalization, validation, exact stock representation, stock status, public visibility, configuration preservation and merged product validity. Keep helpers small; use a narrow public module surface where necessary. No HTTP or D1 imports in the domain.
3. Extend `packages/database/schema.ts` (or a focused schema module re-exported from that entry point) with catalog tables, references, checks and purposeful indexes. Preserve the Drizzle configuration and existing access schemas exactly. Use generated migration history and a narrowly scoped custom migration if needed for invariants not expressible in Drizzle. Never edit applied migrations/snapshots. Seed the one menu order row safely in the new migration, using the same timestamp convention as existing tables. No sample restaurant data.
4. Define and export strict catalog Zod schemas and inferred types in `packages/contracts/catalog.ts` (split only if justified). Keep domain types independent of Zod/HTTP and avoid duplicated conflicting sources of truth. Validate shape at the contract boundary; validate cross-field merged state and database-dependent rules at the correct layer. Do not wire new routes. Keep existing OpenAPI path output unchanged; catalog schemas must be suitable for later OpenAPI registration and their JSON Schema conversion tested. Document any semantic constraint not expressible by generated JSON Schema.
5. Add domain, contract and local D1 migration/constraint tests. Include catalog files in measured coverage. Do not reduce existing thresholds or skip regression tests to pass the gate.
6. Run the verification commands in [Testing](../Testing.md). Update relevant durable backend documentation/index only if new permanent guidance is established. Keep AGENTS.md concise; do not rewrite unrelated specifications.

## Expected implementation areas (illustrative, not mandatory file count)

```text
orient-system-be/
  apps/api/src/modules/catalog/domain/
  packages/contracts/catalog.ts
  packages/database/schema.ts
  packages/database/migrations/
  tests/
  specifications/catalog/
```

Do not create empty application, infrastructure or presentation layers solely for symmetry. If useful, define a small pure persistence mapping helper; do not build speculative repositories or CRUD use cases. Preserve the existing modular monolith and dependency direction. Use the existing pinned stack; no new runtime dependencies without explicit justification and approval.

## Scope boundary

**In scope:** Product, Category, MenuConfiguration, InventoryConfiguration, MediaAsset metadata, MenuOrder singleton; DB constraints and migration; request/response schema definitions, pure business rules, relevant tests. Prepare nullable image references but do not add R2 operations. Define `expectedVersion` and `expectedOrderVersion` in contracts, not a live concurrency service. Document idempotency as a mandatory prerequisite to future write endpoints.

**Not in scope:** idempotency table/service/cleanup (BE-02); routes, route registration, HTTP middleware, CORS changes, error response routing, application CRUD, audit writes, new access behavior, R2 bindings/provisioning, actual media upload, menu reorder transaction, public menu HTTP endpoint, frontend, staging deployment, remote migrations, orders, financial features, new settings tables, stock movements or caching. Do not add an endpoint that bypasses BE-02 just to demonstrate a model. Tests may seed records directly in isolated local DBs.

## Acceptance criteria

- All six domain concepts are represented, with nullable independent configurations and prices/image on Product; no legacy fields or duplicate category names persisted on Product.
- All confirmed domain rules and boundary cases in Models and Contracts are implemented or, when they require future application transactions, explicitly documented and covered by tests for the pure portion.
- New migrations apply cleanly to a fresh database and to a database with existing access tables/data. Existing access triggers, data, migration history and contract output are intact. Singleton initialized once; no sample products/categories.
- DB enforces representable invariants (foreign keys, one configuration per product, ranges, active-name uniqueness, timestamps, valid enum values); cross-table active-state constraints have documented ownership and cannot be bypassed by future endpoints.
- Zod rejects mass assignment and invalid shapes; nested patch semantics are explicit; public DTO excludes private data. Contract tests cover null, zero, omitted fields and safe integer bounds.
- New domain/contracts/schema enter coverage; existing suite and build pass; no weakening of safety/coverage gates.
- No new callable catalog endpoints, remote changes, commits or deployment. Return a concise implementation report with migration names, test results/coverage, assumptions and remaining BE-02 prerequisites. Report failed/skipped checks truthfully.
