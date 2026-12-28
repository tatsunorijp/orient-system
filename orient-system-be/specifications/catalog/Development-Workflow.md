# Development workflow — reuse without losing test isolation

## Goal

Reduce repeated setup and verification work for Codex CLI and local developers. Do not optimize away the very database isolation that exposes race, rollback and migration defects. No separate tooling platform or unrelated Manager work in BE-02.

## Existing tools (inspect before adding anything)

The merged BE-01 baseline already provides:

- Root `./dev setup`: installs both packages, prepares local settings/certificate workflow and applies local migrations. `./dev user`, `./dev --servers`, `./dev --check` and normal `./dev` support manual development. `infrastructure/scripts/local.ts` avoids overwriting existing local settings, and `pnpm db:migrate` applies pending local migrations. Keep the existing localhost/installation safety checks.
- Backend `tests/harness.ts`: creates a local Wrangler harness, two isolated Worker/DB bindings, random test secrets, fixtures, migration helpers, HTTP/session helpers; applies migrations in `beforeAll` and closes the harness in `afterAll`.
- `pnpm check:static`, `pnpm test`, `pnpm coverage`, `pnpm --silent openapi`, `pnpm bundle`; CI already uses static checks plus coverage (one test execution) and pnpm caching.

Use these first. Do not call `./dev setup` as a prerequisite for every backend test. It unnecessarily installs frontend/browser dependencies for backend-only work. Do not generate new app scaffolding, TLS certificates or test accounts in the repository by hand on every iteration.

## Recommended execution tiers

| Tier                          | Command / purpose                                                                                                                                    |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| One-time or dependency change | `pnpm install --frozen-lockfile` from the backend; reuse installed dependencies and pnpm store while lockfile and pinned toolchain remain compatible |
| Fast feedback                 | `pnpm exec vitest run <specific-test-file>` or `-t <test-name>`; pure unit tests need no Wrangler DB harness                                         |
| Phase feedback                | A focused suite for idempotency pure tests + real D1 integration/migration tests; use actual file paths selected by implementation                   |
| Static feedback               | `pnpm check:static` at appropriate checkpoints, targeted lint/type checks during iteration                                                           |
| Final gate                    | `pnpm check:static` + `pnpm coverage` + `pnpm --silent openapi` + `pnpm bundle`, then staging dry-run when relevant                                  |
| Manual UI / local API work    | Existing local dev commands; persist synthetic demo DB locally, apply only pending migrations; do not share it with automated tests                  |

Use the pinned Node/pnpm versions from the applicable package and CI. No repeated dependency installations unless missing, changed or incompatible. Use existing workspace/toolchain rather than creating another project or downloading runtime dependencies for each test.

## Small reusable scripts and fixtures

This phase authorizes small targeted developer-tooling improvements where useful. Prefer existing commands over duplicating logic. Suggested `package.json` aliases, if they improve actual usage:

- `test:idempotency`: runs the explicit new phase test files with the pinned Vitest CLI, forwards suitable filtering arguments if useful. Test names and filenames must match the actual implementation.
- `verify`: uses existing scripts to run static checks, full measured tests, API document generation and dry-run bundle once; propagate the first failed command; no hidden network/deploy/remote operations. Do not run both the full normal test suite and full coverage suite in this alias. Use cross-platform pnpm/Node conventions; avoid brittle shell-specific scripts. If an alias duplicates a simpler documented command sequence without material value, omit it and explain why.

Reuse `tests/harness.ts` and the scoped fixture pattern established by BE-01. Add small helpers for an authenticated actor, isolated business row/version, deterministic keys/time values, controlled failure injection and checking effect/audit/replay state where repeated in multiple tests. Keep these helpers in test code, outside Worker bundles. Avoid a global fixture god object, generic test framework or separate harness for each assertion. Preserve independence between tests and avoid mutable fixture state shared by separate runs. Do not refactor the entire Access test suite for this phase.

Within one suite, reuse the harness and migrated local test database where safe, with per-test unique fixture IDs and scoped cleanup. Tests that mutate global triggers, singleton state or migration history must be separately isolated or restore the state reliably. For migration tests, verify from an empty or previous-schema DB every time. For concurrency tests, use distinct adapter/request contexts against the same per-test database. Use deterministic barriers and short targeted waits only when required; never depend on random timing or a shared live dev DB. Keep real D1 integration tests mandatory for transactional guarantees.

## What to retain locally

| Retain / reuse                                                         | Never use as a shared test baseline                                    |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Installed `node_modules` and pnpm store keyed by toolchain/lockfile    | Old mutable SQLite/D1 database copied across test runs                 |
| Existing ignored Wrangler tooling caches                               | Stale database state after previous test runs                          |
| Local-only synthetic demo DB for manual exploration and UI development | Real customer/production database, audit data or session tokens        |
| Versioned migration files and reusable deterministic fixture builders  | Persisted credentials, auth tokens, real user data, production exports |
| Ignored generated coverage/build artifacts for inspection              | Old coverage results as evidence of a new code revision                |

Do not commit `.wrangler` state, DB files, `.dev.vars`, certificates/private keys, node_modules, coverage or generated build artifacts. Verify existing ignore rules. Do not add destructive reset commands targeting remote or real local restaurant data. If a reset is genuinely needed for automated tests, use an explicitly created temporary test resource and narrowly scoped deletion. No remote D1 credentials or network dependency for the test gate.

## Performance evidence and optional future work

Measure before introducing a complex snapshot or shared harness change. Capture elapsed times for a focused phase suite and the full validation on the same machine; optionally measure repeated startup/migration cost if it is a bottleneck. Compare equivalent test work and state whether dependencies were already installed. Report measured numbers or say not measured. Do not promise a fixed speedup.

Only if repeated migration setup becomes a demonstrated bottleneck, consider an immutable, version-keyed **synthetic schema/fixture snapshot** with an independent copy per test suite. Key it on all migration contents, pinned runtime/toolchain and fixture version; invalidate on any change; never reuse mutated state. Migration acceptance tests must continue applying the actual migrations from scratch and from a prior schema. Verify that the pinned Wrangler/D1 harness supports the proposed mechanism before adopting it. This snapshot system is explicitly out of scope for BE-02 unless the user separately approves it after evidence.

Update `documents/testing.md` with the useful commands and safe fixture guidance actually implemented. Keep AGENTS.md concise. A change to test workflow must not reduce coverage, fail-open security behavior, isolation, or CI checks.
