# Phase 3 — Application Core

Temporary implementation context for review and approval. Do not execute until the project lead approves this scope. Permanent rules remain in the package's `documents/` and `AGENTS.md`; do not copy this plan into them.

## Objective

Connect the existing React foundation and design system to a minimal application composition: router, layouts, configuration, HTTP transport, query provider and session boundaries. Prepare Phase 4 to implement login and logout without restructuring the app. The only live access operation proposed here is read-only session lookup; no sign-in UI, credential submission or logout mutation.

## Reading order

1. [Implementation plan](implementation-plan.md): scope, architecture, order and decisions.
2. [Routing and composition](routing-and-composition.md): route tree, shell, navigation and guard behavior.
3. [Configuration, HTTP and session](configuration-http-session.md): runtime config, transport, query and contract.
4. [Validation and handoff](validation-and-handoff.md): baseline, acceptance, cleanup and reporting.

Before implementing, read the root and Manager AGENTS.md, then the relevant existing guides: `documents/architecture.md`, `decisions.md`, `state-management.md`, `coding-standards.md`, `testing.md` and `design-system/README.md`. For the backend, read `orient-system-be/README.md`, `orient-system-be/specifications/login/03-API.md`, and generate OpenAPI with `pnpm --silent openapi` in the backend package. General product context stays in `specifications/all/` at the repository root. Verify paths against the current checkout.

Baseline reviewed: main commit `6feaa73f519c7fa576ad0d4f540a6264cace762e`. The Manager CI completed successfully (17 Vitest tests, 18 Playwright tests, app and Storybook builds). See https://github.com/tatsunorijp/orient-system/actions/runs/51674384526. Recheck on the actual working tree; no requirement to roll back later approved changes.

## Start prompt

After approval, run Codex from the repository root with the following prompt:

> Implement Phase 3 (Application Core) of the Orient System Manager. Read the root and Manager AGENTS.md and the temporary context in `orient-system-management/specifications/application-core/README.md`, following its reading order. Inspect the current implementation and the generated backend OpenAPI before writing code. Preserve the approved design system and independent package boundaries. Implement in the specified sequence; use the existing tools and tests, verify compatible pinned React Router and TanStack Query versions, and add no unrelated dependencies. Keep authentication mutations and login UI for Phase 4. No backend changes, provisioning or deployment. Update only the affected permanent guides with the implemented decisions, keep temporary specs removable, run all validation commands and report actual results, discrepancies and remaining risks. Do not commit or push unless requested.
