# BE-05 — Media and R2

## Objective and baseline

Deliver the next backend Catalog slice: secure bounded JPEG/PNG/WebP upload, private image read, explicit unreferenced removal, conditional public image delivery and guarded product image association. BE-04 Products API and FE-04.1 Catalog UX are merged at develop `a6eba8f61dae5ea3bb9a56dffa5a82dbc722441e`. Branch `feature-products/be-05` already contains a separate completed-context cleanup commit `f1b83b76bd556796be502f6e8f742204e196834c`. The first Categories staging deployment predates these changes; remote technical qualification is not complete.

## Read by task

1. Root and Backend AGENTS.md; [Media API](../Media-API.md), [Media Recovery](../Media-Recovery.md), [BE-05 tests](../Testing-BE-05.md) and relevant [Models](../Models.md), [Contracts](../Contracts.md).
2. Permanent backend decisions 001, 004, 005, API-Contract.md, testing.md and staging.md. Read actual contracts/schema/migrations, products application/domain/infrastructure, Catalog route allowlist, shared HTTP and idempotency public port, Env and scheduled entry point.
3. Inspect local Wrangler and staging example, target/inventory validation, operator scripts and isolated test harness before modifying bindings. Keep existing credential-free CI and exact resource checks. Read official R2 conditional operation and consistency references linked in Media-Recovery.md.
4. No Figma or Manager implementation context is necessary. FE-05 will implement the [approved browser optimization and editor workflow](../../../documents/API-Contract.md#fe-05-handoff) separately.

## Implementation sequence

### A. Prove the cross-resource design first

Before building routes, inspect the existing replay lookup and guarded executor. Specify a small durable intent/reservation and retirement state machine, exact actor/key/fingerprint/generation scope, completion and cleanup guards, authorization checks, expiration policy and the behavior at every D1/R2 failure boundary. Address a delayed put after negative HEAD or deletion explicitly. Preserve one logical mutation, durable recovery, immutable never-reassigned storage keys and atomic final D1 snapshot/audit. Keep the 24-hour pending window, storage-independent logical DELETE and progressive verification in [Media Recovery](../Media-Recovery.md). No new framework or speculative shared recovery architecture.

Add an additive migration only if necessary for durable recovery, with actual Drizzle snapshot and journal, fresh and populated upgrade tests. Never rewrite 0000–0007 or reset an existing database.

### B. Bindings, validation and upload

Extend local/test/staging configuration safely for a dedicated private bucket. Implement small bounded multipart parsing, exact content validation/digest, typed media DTO and canonical server URL, narrowly scoped public module ports, conditional create-only R2 adapter and durable finalization using the existing guarded write infrastructure. Enforce static JPEG, PNG and WebP with inclusive limits of 2 MiB, 4096 pixels per side and 12,000,000 pixels. Keep the multipart and JSON caps, authorization and preflight scope intact. Test real local R2 writes/readbacks and deterministic uncertain acknowledgements.

### C. Reads, reference safety and removal

Implement authenticated admin bytes and application-level published-only public bytes. Reuse visibility rules, no-store initially and safe binary headers. Extend existing Product POST/PATCH merge and guarded statements for ready references, pair changes, no-op and version semantics; keep every unrelated BE-04 rule. Implement explicit guarded logical deletion, zero-reference check across historical rows, durable cleanup and bounded maintenance. Do not delete old images on product edit or soft-delete. No public menu, upload UI, cache framework or infrastructure beyond the required private storage.

### D. Verification, integration and permanent documents

Implement [MEDIA-01 through MEDIA-17](../Testing-BE-05.md) with actual local D1/R2 plus controlled adapter faults. Measure relevant SQL plans and bounded maintenance. Generate OpenAPI for exactly four new operations and update product image behavior. Update the permanent API, persistence, idempotency, module/maintenance, staging/target and testing documents to reflect actual implemented behavior. If a new permanent recovery decision is warranted, add it under documents/ and link the index instead of duplicating rules. Record actual integration results and remaining release prerequisites. Keep active phase specs until independent review.

## Final gate

From orient-system-be, use the pinned toolchain and installed dependencies. Run focused tests first, then the existing full coverage gate:

```sh
pnpm check:static
pnpm coverage
pnpm --silent openapi
pnpm bundle
pnpm staging dry-run --instance example --env staging
```

The final dry-run is credential-free and may require both packages installed. Verify local migrations and R2 with isolated resources; no reset of developer data. Preserve quality thresholds, existing CI workflows, branch protections and Access configuration. Do not claim remote qualification based on local simulation.

## Scope exclusions and Definition of Done

No Manager/FE-05 implementation, public menu/order BE-06, inventory movements, additional attachment types, image transformations, user management, release identification, persistent client recovery, new dependencies without explicit review, generic distributed framework, new remote resources, remote migrations, Access policy changes or deployment.

Done means all four routes and existing product image association work in the actual local runtime; upload and delete use durable idempotency with safe cross-resource recovery; publication/reference/authorization invariants survive races, faults and restarts; migration and target safeguards are verified; existing regressions and full gate pass; permanent docs and API accurately describe the contract and limitations. Report actual test counts, coverage, observed storage outcomes, migration changes, cleanup semantics, assumptions and readiness for FE-05. Identify any remaining risk rather than silently marking an untested case passed.

Do not commit, push, open or merge PRs, change branch protection or deploy automatically as part of implementation. Keep the work on `feature-products/be-05` for independent review; intended PR target is develop.
