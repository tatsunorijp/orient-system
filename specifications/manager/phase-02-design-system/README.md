# Phase 2 — Design System execution context

**Status:** temporary, for review and execution only. This folder is not the permanent Manager documentation or an additional AGENTS.md hierarchy. Do not copy its documents into the runtime source or treat the provisional inventory as an approved component specification.

## Objective

Build the reusable React Design System for the Orient System Manager, based on the existing Figma Components page. Reconcile the Phase 1 documentation first. Preserve the working Phase 1 scaffold and deliver a verifiable design system, independently of business features or backend integration.

Repository: https://github.com/tatsunorijp/orient-system

Reviewed baseline: `main` commit `4da6a8ada07ccd1c9fe5533720a9118ef8b7ea73`. GitHub Actions Manager validation run `51614330721` passed (frozen install, check, build and Chromium E2E). Reinspect the current checkout before making changes; do not overwrite newer user work.

Figma: [Orient System — Components](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=1-2). The top-level page listing was confirmed: Components `1:2`, Screens `0:1`. The detailed Components inspection was blocked by the Figma Starter MCP request limit. No token values or exact variants are certified by this packet.

## Reading order

| File | Purpose |
| --- | --- |
| [01-phase-01-reconciliation.md](01-phase-01-reconciliation.md) | Repair Phase 1 documentation and verify the baseline |
| [02-implementation-plan.md](02-implementation-plan.md) | Phase 2 boundaries, architecture, sequencing and deliverables |
| [03-figma-audit-and-tokens.md](03-figma-audit-and-tokens.md) | Source-of-truth extraction, token mapping and theming |
| [04-components-and-storybook.md](04-components-and-storybook.md) | Component contracts, accessibility and isolated catalog |
| [05-validation-and-handoff.md](05-validation-and-handoff.md) | Tests, CI, permanent documentation and completion criteria |

Read the relevant repository AGENTS.md files first. Use the current repository documentation and the approved Figma design as the source of truth; follow explicit user decisions over proposals. Write project files, tests, comments and documentation in English; preserve actual localized product copy where applicable. Keep contextual guidance concise and avoid loading every document for unrelated work.

## Execution gate

1. Apply the Phase 1 reconciliation and check links.
2. Audit the Figma Components page and record the source evidence. Do not guess missing values or variants.
3. Implement verified foundations, then components, stories and tests. If Figma detail is inaccessible, complete independent reconciliation and tooling tasks; explicitly report which visual work is blocked and what export or reference is needed. Never describe approximations as Figma-compliant.
4. Update only the lasting guidance justified by the implemented code. Record verification results and remaining gaps. Do not silently expand the scope.

These temporary files can be removed after execution and review. The finished Manager must not rely on them as permanent documentation. Do not delete input files before the user can review the result; do not remove unrelated specifications or user work.

## Suggested Codex request

> Execute Phase 2 using this temporary context folder. Read the repository and Manager AGENTS.md, then the documents linked in this README as needed. First reconcile Phase 1 documentation. Inspect the real Figma Components page before implementing visual tokens and components. Follow the scope and acceptance criteria, preserve the independent backend, and report any missing design evidence or failed checks. Do not implement login, API integration, routing, business features or deployment. Keep permanent documentation concise and aligned with the actual implementation. Do not commit, push, deploy or modify Figma unless separately requested.
