# BE-02 — Idempotency Infrastructure

## Goal

Deliver the smallest reusable infrastructure that makes every future Catalog database mutation safe to retry within a 24-hour default retention window. It must protect the business effect, audit and original successful response as a single durable outcome. This is a foundation phase, not a CRUD phase.

## Read by task

1. Root and backend `AGENTS.md`; backend `documents/004-catalog-persistence.md`, `documents/002-access-consistency.md`, `documents/001-worker-modules.md`, `documents/testing.md` and relevant `documents/API-Contract.md` sections.
2. [Idempotency requirements and design](../Idempotency.md), [acceptance tests](../Testing-BE-02.md), [developer workflow](../Development-Workflow.md).
3. Existing catalog [models](../Models.md) and [contracts](../Contracts.md) only where needed for future integration boundaries; BE-01 is already merged.
4. Inspect `packages/database/schema.ts`, migration journal/snapshots, `packages/contracts/errors.ts`, `packages/contracts/openapi.ts`, `apps/api/src/shared/{http,manager,failure}.ts`, `apps/api/src/index.ts`, Access public actor interface, guarded writes in Access infrastructure, `tests/harness.ts`, `tests/concurrency.test.ts`, `tests/issuance.test.ts`, migration tests, `vitest.config.ts`, `wrangler.json`, staging template/validation and package scripts.

The BE-02 quality review covers `feature-products/be-02` at `23c8e4baa2c44e7855af08a50381a7a14daca5ac`. Preserve unrelated changes and all historical migrations.

## Implementation sequence

### A. Establish the design and invariant

- Define the operation descriptor, validated UUID key, canonical fingerprint, stable domain/application errors, bounded replay result and retention policy. Define an explicit write port that does not suggest unsupported interactive D1 transactions.
- Select a D1 atomic implementation satisfying the invariants in Idempotency.md. Explain how failed conditions force rollback before commit; demonstrate this with tests rather than relying on `meta.changes` checked after a batch.
- Keep inner layers independent of D1, Hono and Zod. Use the existing module composition and dependency rules. Prefer a small shared feature-oriented infrastructure surface over a general transaction framework, speculative class hierarchies or a generic SQL interpreter.

### B. Persist and execute

- Add the idempotency table and index via the next additive Drizzle migration(s); preserve earlier migrations and snapshots, including Access triggers and catalog name-key triggers.
- Implement authoritative lookup/replay, conflict detection, expiry, bounded atomic execution and outcome recovery. Recheck authorization at the relevant database boundary. Build trusted response snapshots before the write commits.
- Integrate header parsing and stable error definitions as reusable opt-in presentation helpers. No production route uses them yet. Preserve existing Access HTTP behavior and OpenAPI paths. Document how a later opted-in route adds CORS support and its required header to OpenAPI.
- Extend the existing scheduled cleanup entry point, which currently invokes Access cleanup on the hourly cron `17 * * * *`. Keep Access cleanup semantics; run both cleanup tasks independently, report failures safely and fail the scheduled invocation if either fails. Use the current per-instance DB binding. Do not add another cron or cloud service unless an explicit documented dependency requires it.
- Require trusted preconditions and immediate direct row-count checks on each set-based write. Keep one required audit and one completion. Verify nonempty postconditions after the audit and before completion. Validate the aggregate budgets in [decision 005](../../../documents/005-idempotency.md) before dispatch.
- Add static assertion markers without changing the historical schema. Reconcile before returning typed conflicts. Fail closed on unknown errors or inconsistent predictions. Incompatible releases may lose replay compatibility. Preserve compatible records and current fingerprint vectors.

### C. Prove the design with actual D1

- Use a test-only representative mutation that updates a product/category or an isolated fixture counter with a version/precondition, writes the existing audit row and saves the response. Include a multi-statement mutation with a late failure and a guarded zero-row failure after an earlier write. Prefer real Catalog fixture rows when practical. Test-only endpoints, fixtures, triggers and helpers must never be exported or registered by the production Worker. Do not add a permanent demo/counter table or seed to production migrations.
- Exercise active product unlinking, historical links, soft deletion and one order revision change for empty categories and categories with more than sixteen products. Verify membership changes including equal-count swaps, stale derived counts, trigger effects, postcondition failures and boundary budgets. Keep the example test-only.
- Exercise two independent callers sharing one local D1, including lost response after commit, races, expired rows and authorization changes. Test instance isolation using the existing second local Worker/binding. Confirm the implementation cannot be bypassed through an exposed unprotected mutation; no new catalog routes are registered.
- Follow the [acceptance matrix](../Testing-BE-02.md). Maintain all coverage thresholds. Include shared infrastructure and helpers in production coverage scope. Do not use mocks as proof of SQLite/D1 transaction behavior.

### D. Keep development efficient and document adoption

- Follow [Development-Workflow.md](../Development-Workflow.md). Add small scripts/aliases only when they remove repeated work; do not build a new test orchestration platform.
- Record the implemented write/replay pattern and failure semantics in `orient-system-be/documents/005-idempotency.md` (or the next available numbered document), link from documents index and update catalog persistence/API/testing guidance as relevant.
- Add an Access write applicability matrix to the durable decision: existing profile writes, sign-in and failed attempts, sign-out/session revocation, session cleanup, and operator credential changes. Document safe future migration/handling, not an unsupported claim that all current Access writes already use the generic mechanism. No authentication behavior changes in this phase.
- Update the catalog README's current-phase pointer/roadmap and relevant test index. Keep BE-01 models/contracts; retire completed phase material only after accepted decisions are preserved. Do not overwrite unrelated context or create a historical archive inside the repo.

## Scope exclusions

No production Catalog CRUD, menu ordering endpoint, upload/R2 adapter, order/financial functionality, frontend, new auth header requirement, raw credential replay, dedicated cache, distributed locks, queues, Durable Objects, new dependencies without approval, remote migration, or deployment. No broad refactor of existing Access code. No global request-size/CORS change. Future R2 workflows require separate cross-resource recovery, not a claim of cross-service ACID.

## Definition of done

- Additive migrations apply to empty and populated Access+Catalog databases without altering old rows/triggers or reset of menu revision; migration metadata is consistent.
- Durable unique scope, canonical request fingerprint, explicit failure mapping, bounded original responses and default 24-hour expiry; no persisted secrets or incomplete claims in the D1-only execution path.
- Authenticated actor and current permission enforced before replay and in guarded writes; stale session/role changes cannot bypass checks.
- At most one committed business effect per scoped key during retention, including concurrent requests and ambiguous commit outcomes; audit and replay record commit with the mutation or all roll back.
- Replayed success does not change business versions/timestamps, create another audit entry, or recompute the response from current resource state. A true successful no-op is replayable without an artificial version bump.
- Expired records are not replayed; cleanup is bounded, safe under concurrency and idempotent; expired-row reuse does not require cron to have run.
- Real local D1 acceptance tests and existing full regression gate pass. No lowered thresholds or production test endpoints. Existing API behavior remains compatible.
- Provide a concise report including architecture, implementation limitations, test/coverage results, commands, actual CI status if known, and BE-03 adoption instructions.
