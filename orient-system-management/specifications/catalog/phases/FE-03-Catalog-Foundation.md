# FE-03 — Catalog Foundation

## Objective

Deliver the protected Catalog navigation and category contract foundation for the first usable vertical slice. FE-01 delivered visual primitives. FE-02 delivered operation lifecycle, session-scoped recovery and the validated cache refresh contract. BE-03 delivered Category CRUD. FE-03 establishes a small real foundation; FE-04 connects categories to the backend, including list, search, pagination, forms, keyed writes, resource refresh and reconciliation. Products/Media/Menu remain later deliveries.

## Read first

1. Root and Manager AGENTS.md; Manager README and relevant sections of `documents/architecture.md`, `documents/state-management.md`, `documents/blocking-operations.md`, `documents/testing.md`, and `documents/design-system/README.md`.
2. [Catalog foundation contract](../Catalog-Foundation.md) and [FE-03 acceptance matrix](../Testing-FE-03.md).
3. Supplied latest approved Figma file and unchanged V14 HTML: inspect only relevant page shell, navigation and tab instances/master components, in both themes. Do not commit references. Use existing approved components and report missing visual evidence if unavailable.
4. Manager `src/app/{App.tsx,copy.ts,layouts/ProtectedLayout.tsx,router/paths.ts,router/SessionGuard.tsx}`, related unit/browser tests; design-system public exports, Navigation, Icon and tokens; existing Auth entry point/privateQuery, shared API client/transport/keyed allowlist and FE-02 tests.
5. Backend `documents/API-Contract.md#categories`, `packages/contracts/catalog.ts` and `packages/catalog/values.ts` for the actual DTO, input and pagination semantics; relevant OpenAPI/contract tests if needed. Do not inspect unrelated backend implementation.

Verified preparation baseline: develop `8d76737775e4d12703ce3f02c7f0fc0a50bf49d1`; merged PR #10 head `dbc16dc01dea1137dbe9e95eab328b39abe9ca08`. Check latest develop and branch before work. FE-02 CI: 278 Vitest, 65 browser tests, both builds and staging passed. Use `feature-products/fe-03`; PR target develop.

## Implementation sequence

1. Inspect existing shell, verified-session handoff, navigation, role and design-system contracts. Confirm relevant visual references and report discrepancies. Use the proposed `/products` path and temporary category-first tab availability policy, preserving the final approved order and Menú default once available. No placeholder business data.
2. Establish the `features/catalog` boundary and public entry point. Add the protected page route, safe return allowlist, sidebar item and localized copy. Keep app composition and feature page responsibilities separate. Preserve all Access and responsive navigation behavior.
3. Compose the three tabs using the existing controlled Tabs primitive, with the honest minimal unavailable status for the category-only foundation. Ensure disabled tabs cannot activate and no hidden or visible Catalog network queries run yet. Avoid unused generic components and maintain accessibility in both themes.
4. Implement the narrow CategoryDTO/read contract boundary and strict decoders, with thin GET adapters tested against BE-03 shapes and the existing client. Establish resource-based query-key factories and role boundary for FE-04; no live business calls from the FE-03 page, no write consumer, no speculative Product/Menu runtime API. Use fixtures only in tests. Match the pinned backend semantics and keep builds independent.
5. Verify route and return-path security, visual shell, DTO/adapter and key semantics. Preserve the approved FE-02 architecture and all regression tests. Document actual FE-04 handoff: resource-owned invalidation, active-query semantics, cancel-before-invalidate, original session scope, workflow ownership, uncertain reconciliation and separate read retry. Do not implement Catalog invalidation functions in this phase.
6. Run focused tests and the complete Manager gate. Inspect the final diff and update relevant permanent architecture, testing and state management guidance where needed. Keep FE-03 specifications active through review. Preserve the permanent FE-02 guides and regression tests. Keep temporary handoff files outside the repository.

## Scope exclusions

No real category list/search/pagination/form UI or CRUD in FE-03, mounted Catalog data fetching, invalidation engine, fake data, optimistic updates, automatic retries, server schema/contract changes, Products/Media/Menu endpoints or management, Stock/Orders/Payments, generic global store/cache manager, new dependencies, route proliferation, unrelated design-system/Access/CI refactors, persistent operation state, or deployment. No Figma/HTML implementation copied into production. Keep existing AGENTS concise and workflow unchanged.

## Done when

- Protected `/products` works for all verified roles through existing shell/auth and exact safe return policy, with accessible single Productos link across desktop/mobile/collapsed navigation.
- Three tabs are in approved order; temporary category-first availability is explicit, disabled tabs do not activate, honest placeholder is visible, no fake or live business data on the foundation page. Final Menú default remains the documented target.
- Minimal category DTO/read adapter and key conventions are contract-aligned, independently testable and ready for FE-04. No business write bypass or backend import; actual invalidation belongs to FE-04.
- Approved design tokens and components are reused; Figma evidence/limitations are reported, both themes and narrow viewports validated. Existing Access, DS and operation/cache regressions preserved.
- All required Manager checks/builds/browser tests complete with evidence; permanent docs match implemented behavior, no speculative files or stale references. Report any environment blockers honestly. No automatic publishing.

## Final report

Include changed-file inventory, route and role behavior, temporary availability policy, Figma/HTML evidence and discrepancies, contract parity and key examples, dependencies reused, exact test commands/counts/results and remaining FE-04 responsibilities. Distinguish tested transport adapters from actual live integration. Report limitations, readiness and any justified deviation from this scope. User will review manually before publishing/merging.
