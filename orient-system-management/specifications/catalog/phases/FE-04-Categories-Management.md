# FE-04 — Categories Management

## Objective and baseline

Deliver the first complete business vertical slice in the Manager, using the already implemented BE-03 Categories endpoints, FE-01 design system, FE-02 Operations/cache contract and FE-03 Catalog Foundation. No foundation rewrite. PR #11 is merged; preparation base `4e1df7608cffd82b53d87df0939f60f9ddfe6621` on develop. Final FE-03 CI: 302 Vitest in 23 files, 67 Playwright, both builds and staging dry-run passed. Check actual current branch/tree before implementation.

## Required context (read on demand)

- Root `AGENTS.md`, Manager `AGENTS.md`, `README.md`.
- [Categories Management](../Categories-Management.md), [Cache and reconciliation](../Categories-Cache-Reconciliation.md), [Acceptance tests](../Testing-FE-04.md).
- Manager `documents/architecture.md`, `documents/state-management.md`, `documents/blocking-operations.md`, `documents/design-system/README.md`, `documents/testing.md` and existing Catalog, Auth and Operations public contracts.
- Backend `documents/API-Contract.md#categories` and `documents/005-idempotency.md`, `packages/contracts/catalog.ts`, `packages/catalog/values.ts`, relevant BE-03 routes/tests (reference only). No runtime backend imports.
- Latest approved `.fig` and `Orient-System-Productos-v14.html` supplied outside Git. Use current Figma components/instances and both themes; prototype data and logic are not authoritative. See the main specification for differences.

## Implementation sequence

1. Verify baseline, read the actual Catalog, API, session and operations code. Identify category-specific Figma nodes. Confirm source of role and the protected route composition. Keep the existing navigation intact.
2. Compose real list and detail query options using the approved query factories and adapters. Capture inputs once; use privateQuery, AbortSignal and the configured client. Build name-only search, pagination and all loading/error/empty/refetch states. Prove request/response consistency and no unneeded queries.
3. Build category create/edit forms and deletion confirmation with existing components. Pass verified role from App composition (no feature imports from app); ensure read-only users cannot submit. Use fresh detail before editing, pinned version, local validation and immutable keyed write actions. Preserve drafts and render localized error states.
4. Implement `queries/invalidation.ts` for actual category resource dependencies. Wire one workflow-level Operations owner, one OperationFeedback, success toast and targeted refresh; handle errors, explicit recovery, conflicts and review obligations, session changes and focus. Follow the separate cache/reconciliation specification. Use existing scope helpers; justify only narrowly necessary infrastructure changes.
5. Test real feature consumers (not a duplicate mock implementation), actual browser UI and all previous infrastructure regressions. Where local runtime is available, exercise the real local BE/D1 against a disposable local installation following the documented dev setup, not staging/production. Report what was actually run and what remains unverified. No new automated full-stack platform in this phase.
6. Run complete Manager gate, inspect final diff, update permanent docs and handoff. Leave specs active through review. Report all findings and limitations; do not publish changes automatically.

## Out of scope

Products CRUD, stock, media/R2, menu read or ordering, public storefront, new BE endpoints/schema, operation-status endpoint, persisted recovery, cross-tab data sync, optimistic updates by default, global stores/event bus, new packages, CI changes, unrelated refactoring, remote setup/migrations/deployment. Do not change Menú/All Products availability or final intended tab order. No speculative feature services.

## Definition of Done

- Categorías is functional against the BE-03 contract and is the only enabled tab. Active owner/admin can read/write; active user can read only. Search, pagination and data display reflect server data, no fake records.
- All write paths use the existing keyed coordinator; exact response status/shape, version, immutable replay and known-versus-uncertain outcomes preserved. No accidental duplicate request. A confirmed write remains confirmed on GET failure.
- Feature-owned targeted cache refresh works, with cancellation before invalidation, original verified scope and actual query observer lifetimes. Reconciliation survives closing/reopening editors; no automatic resolution from a successful GET or absence. Apply the [current conflict, uncertainty and repair rules](../../../documents/blocking-operations.md#category-outcomes) when revisiting these regressions. Document the memory-only/no-status-endpoint limitation.
- All acceptance scenarios satisfied; current Manager gate passes. Existing regression tests retained. Actual UI matches available Figma evidence with responsive light/dark behavior, accessibility and focus restoration. Permanent docs consolidated. No unapproved backend/CI/protection/deploy changes. Report actual local/CI evidence separately.
