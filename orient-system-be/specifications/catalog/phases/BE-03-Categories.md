# BE-03 — Categories API

## Goal and baseline

Deliver the first production Catalog feature: five protected administrative category operations. Reuse the completed BE-01 models and BE-02 idempotency infrastructure. Implement a working vertical slice without anticipating Products, Media, Menu, or Manager features.

Reviewed baseline: main `2fca29b0a62027fe10b5de16a8ede6f470e0d1e9` after PR #5. Its CI reported 176 passing backend tests in 18 suites; 96.82% statements, 94.04% branches, 99.49% functions and 97.90% lines. Verify the working tree and preserve unrelated changes. These figures are a comparison baseline, not a target to manufacture.

## Read by task

1. Root and backend `AGENTS.md`; [catalog index](../README.md), [Categories API](../Categories-API.md), [BE-03 tests](../Testing-BE-03.md).
2. Relevant sections of [Models](../Models.md), [Contracts](../Contracts.md), [Catalog regression tests](../Testing.md), and backend `documents/001-worker-modules.md`, `004-catalog-persistence.md`, `005-idempotency.md`, `API-Contract.md`, `testing.md`.
3. Inspect `packages/contracts/catalog.ts`, `packages/contracts/openapi.ts`, `packages/contracts/errors.ts`, `packages/catalog/values.ts`, `packages/database/schema.ts` and migrations through `0006_idempotency_assertions.sql`. Review the existing Access module routes, factories, actor and role policies, shared HTTP/Manager middleware, idempotency public API and D1 write adapter.
4. Read `tests/idempotency-category.test.ts` as an example of transaction mechanics, not as production code or the final category business policy. Reuse `tests/harness.ts`, established fixtures, regression and contract tests. Do not read Manager/Figma/HTML specifications.

## Sequence of work

### A. Establish contracts and architecture

- Reuse current Zod schemas and inferred types. Confirm the exact five routes, permissions, success envelopes and errors in Categories-API.md. Avoid unnecessary schema or API changes.
- Add only the Catalog application ports/use cases, domain rules, D1 adapters, presentation routes and entry point required by these operations. Follow explicit per-request factories and the existing module organization. Prefer an appropriately small category read/write port over a generic repository framework. Keep SQL and Drizzle in infrastructure, Zod/HTTP in the boundary, and inner layers independent of framework types. Share pure values and policies; map domain/application outcomes at the boundary.
- Compose into `createApp()` with the established Manager origin and session middleware. No new service, database or runtime. No dependency injection container or speculative empty modules.
- Reuse the existing normalized_name key for name-only search. No normalized description field, migration or backfill is needed. Preserve all prior migrations, snapshots, data and triggers. Add `0007` or the next available additive migration only if another concrete BE-03 requirement independently justifies it.

### B. Implement reads

- GET collection and detail using strict path/query parsing and the existing authenticated session policy. Read only non-deleted categories. All three active roles may read.
- Implement the real normalized name-only search, exact offset pagination, stable sorting and derived product counts. Keep filtering/counting/pagination at the data boundary. Return a consistent page plus total, including an empty page beyond the end. Avoid N+1 and loading the entire product catalog.
- Explicit DTO projection and response validation. Do not expose normalized keys or deletion markers. Document and test the query shape, indexes and any intentional scan for substring search.

### C. Implement writes

- POST, PATCH and DELETE are owner/admin-only and must use the public idempotency write port, with validated semantic path/query/body and trusted actor. Reuse the existing key parsing, fingerprint, authorized lookup, recovery and snapshot mechanism. Route-specific credentialed CORS must allow the key on opted-in mutations only.
- Create appends the category to the active category order and advances the singleton once. Edit supports explicit null description, partial changes and true no-op without a version bump, timestamp change, audit or order revision. A stale version is not a no-op. Enforce active normalized-name uniqueness in the actual transaction, including races.
- Delete is a single guarded set-based operation, not a loop of independent updates. Unlink all active products, append only affected menu members in their prior relative order to the virtual uncategorized menu group, update affected versions/timestamps, preserve historical references, soft-delete the category and advance `orderVersion` exactly once. See the detailed invariants and resource limits in Categories-API.md. Do not simply copy the test-only deletion adapter.
- Use explicit preconditions, `WriteStep.expectedChanges`, postconditions and one audit per effective logical change. Record an empty 204 success for deletion. Treat preflight as advisory. Reconciliation precedes propagation of typed expected conflicts. Keep infrastructure failures safe and non-disclosing.
- Guard generated values, arithmetic, clocks and derived DTO inputs. No post-commit fetch may construct the replay response. Do not bypass the executor or weaken its existing limits to accommodate a plan.

### D. Publish the real contract and verify

- Register exactly five new operations in the existing OpenAPI document (3.1), update its misleading Access-only description as needed, preserve the five Access operations and native login denial. Required idempotency header on the three mutations only; no body/content for 204. Document input-vs-output query schema shapes and refinements, all applicable errors, permission and CORS policy.
- Extend real Worker/Hono and local D1 tests, including direct state assertions and controlled races. Run the [BE-03 acceptance matrix](../Testing-BE-03.md) and complete regression gate. Test all new production paths in the V8-measured runtime as well as bundled Worker requests where meaningful. No test-only production routes.
- Update `documents/API-Contract.md`, `004-catalog-persistence.md`, `005-idempotency.md` only if adoption details change, `documents/testing.md` and the catalog index/contract notes to reflect what actually shipped. Preserve permanent decisions and fix stale references to retired context. Remove no migrations or tests. Keep the active BE-03 specifications until review.

## Development workflow

Reuse the pinned toolchain, compatible node_modules, pnpm store and existing local test harness. Run targeted suites first. A small `test:categories` alias is optional if it simplifies real usage. Do not repeatedly run root `./dev setup`, install browser dependencies for backend work, or rebuild an immutable test snapshot system without evidence. Reuse isolated synthetic fixtures within a suite, not an earlier run's mutable DB. Only install dependencies when necessary; no new external libraries without approval.

Final measured gate from `orient-system-be`:

```sh
pnpm check:static
pnpm coverage
pnpm --silent openapi
pnpm bundle
```

Also run the established example staging dry-run when entry point, migration or target integration changes warrant it. Do not apply remote migrations or deploy. `pnpm check` already runs the ordinary suite; do not run it redundantly before coverage. Keep existing coverage thresholds and production-source inclusion unchanged. Report actual CI status separately from local commands.

## Definition of done

- Five protected category operations match the current schemas and generated API document.
- Auth, role and key enforcement is proven for both first execution and replay; Access behavior is unchanged.
- Search by name only is literal, case/accent-insensitive using the shared normalization, with exact totals/counts and deterministic pagination. Description-only matches are excluded.
- Active name uniqueness, versioning, no-op behavior, soft deletion, complete unlinking and ordering invariants hold under races.
- Business changes, audit and replay record commit together or roll back together. All representative error, timeout, retry, expiry and authorization paths pass using real local D1.
- Populated upgrade/fresh migration tests preserve prior data, trigger behavior and replay records if persistence changes are introduced.
- No premature Products, Menu, Media, frontend or public endpoints. No remote actions, new dependencies or unrelated refactoring.
- Report files, architecture choices, migration requirements (if any), limits and measured query plans, API examples, tests/coverage, commands, remaining risks and readiness for BE-04.
