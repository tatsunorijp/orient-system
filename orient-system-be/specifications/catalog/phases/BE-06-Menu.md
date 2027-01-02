# BE-06 — Menu API and ordering

## Entry point and scope

Implement the next backend Catalog slice on `feature-products/be-06` from merged develop `a7ab60d043bcea6b927c3333ec272426e94e33ee` (PR #20). FE-05 Products Management is complete; the final reviewed baseline passed 406 backend, 388 Manager Vitest and 92 Playwright tests, both builds and staging configuration dry-run (886 total). The first category staging deployment predates these features and full remote qualification is still pending.

Follow root and Backend AGENTS.md. Read [Menu API](../Menu-API.md), [Menu ordering](../Menu-Ordering.md), [acceptance](../Testing-BE-06.md) and relevant [Models](../Models.md)/[Contracts](../Contracts.md). Consult actual implementation and permanent decisions 004, 005, 006, API-Contract.md, testing.md and staging.md as needed. Manager source changes and Figma work belong to FE-06.

## Implementation sequence

1. **Verify contracts and query boundary.** Inspect existing admin/public/reorder schemas, domain visibility, DTO projections, SQL ordering helpers, route policy and current migration. Decide explicit installation currency binding/validation, public CORS boundary and bounded read/reorder limits. Document engineering choices and measurable feasibility. Keep existing models and public allowlist.
2. **Read vertical slice.** Implement coherent full admin menu snapshot and public visible-only menu with filtered categories, order and currency. Reuse projections and visibility policy; prove category/product/count/revision snapshot consistency and no private public fields. No per-member queries or R2 access. Register exact GETs and security rules.
3. **Atomic reorder.** Implement pure complete-order validation/planning and guarded D1 adapter using existing executor. Verify exact membership, original revision, affected row versions, no-op, safe positions and timestamp arithmetic, concurrency and postconditions. Keep one logical mutation, one effective audit and durable replay. Use bounded set-based statements, route-specific bounded body parsing and exact keyed preflight. Preserve unrelated writes, image references and prior ordering behavior. Do not introduce a second executor.
4. **Integration and verification.** Add the three operations to generated OpenAPI, tests for all acceptance groups, actual query-plan and compiler-bound evidence, actual local HTTP smoke as available, and configuration/example/target checks. Preserve all existing quality gates. Add only measured schema/index changes if necessary.
5. **Documentation and handoff.** Update permanent API contract, persistence/idempotency decisions, staging/configuration guidance and testing guide to reflect the implemented endpoints and limits, plus context if assumptions change. Document FE-06 receipt, status/code and invalidation contract. Keep active BE-06 specs through independent review. Do not add speculative Manager specs or alter AGENTS.md without demonstrated need.

## Verification

From orient-system-be use the existing pinned dependencies and run focused tests followed by:

```sh
pnpm check:static
pnpm coverage
pnpm --silent openapi
pnpm bundle
pnpm staging dry-run --instance example --env staging
```

Run actual isolated D1/R2 integration and local HTTP verification. If local runner contention recurs, investigate and report a bounded-worker rerun without weakening thresholds/timeouts; do not change CI to hide instability. Apply local migrations only to isolated fixtures; no developer reset. Existing Manager CI regression should pass; no unnecessary Manager source change or duplicate full local run.

## Exclusions and done

No FE-06 or FE-07 implementation, public storefront UI, public orders/cart, opening hours, inventory movements, settings/currency editing, pricing conversion, release identification, owner provisioning, global cache, public bucket, new distributed framework, dependency without explicit approval, remote resource change, deployment or CI restructuring.

Done means exact admin and public menu contracts and complete atomic reorder implemented, existing visibility and ordering rules preserved, replay and rollback proven in real local D1, configuration and bounds justified and tested, all relevant quality gates passing, permanent docs accurate and FE-06 handoff ready. Report actual test counts, coverage, query plans, migration changes (if any), assumptions and remaining local/remote verification limits. Treat the proposed 128 KiB reorder-only body bound, currency binding and public credentialless CORS as engineering defaults to validate and report, not as previously approved product decisions.

Do not commit, push, open/merge PRs, change branch protections, provision resources, apply remote migrations or deploy automatically. Intended PR target: develop.
