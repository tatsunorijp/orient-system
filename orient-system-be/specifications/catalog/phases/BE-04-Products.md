# BE-04 — Products API

## Objective and baseline

Implement the next backend vertical slice: administrative Products CRUD, full DTOs, reference prices, inventory configuration, menu membership/availability, filters, offset pagination and guarded ordering side effects. Reuse BE-01/02/03. FE-04 Categories has been merged and its staging deployment reported complete, with technical remote checks still outstanding. Preparation baseline develop `1d7e3376559a168e1589a7dbd70c5033d4fe3f5b`; branch feature-products/be-04. Verify current tree and preserve unrelated changes.

This phase does not implement images/R2 (BE-05), the Manager Products UI (FE-05), menu endpoints/reorder (BE-06), public storefront, orders, inventory movements, purchasing/accounting, role hierarchy/bootstrap changes, or pending FE-04.1 UX refinements. See [post-staging roadmap](../../../../specifications/Post-Staging-Roadmap.md).

## Read by task

1. Root and Backend AGENTS.md, [Catalog index](../README.md), [Products API](../Products-API.md), [BE-04 acceptance](../Testing-BE-04.md).
2. Relevant sections of [Models](../Models.md), [Contracts](../Contracts.md), [Testing](../Testing.md), backend documents/001-worker-modules.md, 004-catalog-persistence.md, 005-idempotency.md, API-Contract.md and testing.md. Read completed category context only for shared dependencies.
3. Inspect actual packages/contracts/catalog.ts, errors.ts, OpenAPI registration, packages/catalog/values.ts, packages/database/schema.ts and migrations 0000–0006. Reuse domain/product.ts mergeConfiguration and the existing Catalog composition, Access public API and idempotency public write port. Inspect category production read/write/ordering and relevant D1 tests.
4. Use the existing local D1 harness and fixture patterns. No Figma or Manager files are required.

## Implementation sequence

### A. Contract and module composition

Confirm the five routes against pinned schemas, error/status contract and actual middleware. Implement product-specific ports, use cases, read/write adapters, projection and presentation in the existing Catalog module. Prefer focused product/category files as the module grows; keep layers independent of frameworks and other modules' private internals. Reuse only truly shared helpers. Extend app composition and route-specific keyed preflight. Address nested duplicate JSON keys with scoped validation and regression tests. Avoid speculative generic repositories, DI containers and new dependencies.

### B. Read paths

Implement joined page/detail projection, all filters with consistent total and exact pagination, explicit DTO mapping and runtime validation. Use existing normalized keys, precise scaled values and active reference policy. Measure local query plans; avoid N+1, whole-table JS processing and arbitrary new limits. Existing schema should suffice; justify additive changes only with concrete evidence.

### C. Atomic keyed writes

Implement create, partial update and soft deletion using durable idempotency and the existing guarded executor. Validate merged state, active references, exact tail and structural revision when applicable. Distinguish no-op from effective change, reuse safe arithmetic and shared policies. Prove product, optional configurations, order side effects and derived snapshot together. Keep audit, business changes and replay atomic. Preserve historical response replay, authorization and recovery guarantees. Do not introduce storage/media or menu reorder. Follow Products-API.md for the phase-specific image limitation and ordering guidance.

### D. Verification and publication of contract

Register five OpenAPI operations and update permanent API, persistence, idempotency adoption and testing docs only to reflect actual behavior. Extend existing real D1 and HTTP suites using Testing-BE-04.md. Keep current category behavior and existing tests intact; ensure new product tests cover category interactions. Report decisions, query plans, proof boundaries, migration requirements, remaining risks and readiness for BE-05.

## Final gate

From orient-system-be, reuse pinned Node/pnpm and compatible dependencies. Run focused suites first, then:

```sh
pnpm check:static
pnpm coverage
pnpm --silent openapi
pnpm bundle
```

Run the established example staging dry-run from the backend directory (pnpm staging dry-run --instance example --env staging) if entry point, migration or integration changes warrant it. No remote operations. Coverage already runs the full suite; avoid running pnpm check redundantly before coverage. Keep thresholds, migration history, test harness, existing validation workflows and branch protections. Do not report CI success before checking the published revision.

## Definition of done

- Five production administrative endpoints match the generated API and agreed product model; role, search, pagination, DTOs and stock/price/configuration invariants are verified.
- All three mutations use guarded durable replay, correct version/time/no-op and ordering semantics, atomic parent/config/audit/completion writes, and reference/tail/snapshot proofs under races.
- No premature media, Manager, menu or other scope, and no weakening of security or executor budgets. Report any unresolved engineering defaults before changing product behavior.
- Permanent documentation reflects implemented behavior. Keep BE-04 temporary specifications through independent review; retain earlier permanent tests and decisions.
- Complete existing gate passes and actual evidence/limitations are reported. Do not commit, push, open or merge PRs, modify protections, apply remote migrations or deploy automatically as part of the implementation task. The context is already on the feature branch; intended review PR target is develop.
