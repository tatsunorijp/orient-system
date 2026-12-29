# Manual context updates — FE-02 approved, start FE-03

## Verified baseline

- PR #10 is merged into develop; reviewed head `dbc16dc01dea1137dbe9e95eab328b39abe9ca08`.
- Develop at preparation: `8d76737775e4d12703ce3f02c7f0fc0a50bf49d1`.
- Final Manager CI: 278 passing Vitest tests (21 files), 65 passing Playwright tests, static checks, production and Storybook builds passed. Staging dry-run passed.
- [Manager CI](https://github.com/tatsunorijp/orient-system/actions/runs/52448914573), [Staging CI](https://github.com/tatsunorijp/orient-system/actions/runs/52448914613).

## Add

Copy only the `orient-system-management/` subtree of this package into the repository root. It contains three new FE-03 specifications. Keep this file, START-HERE.md, the supplied latest `.fig` and the original V14 HTML outside the versioned repository. Do not replace production code with prototype code. The visual files are supplied separately.

## Retire

After verifying the actual merged tree and preserving accepted decisions in the existing permanent guides, remove these FE-02-only temporary specifications:

- `orient-system-management/specifications/catalog/Operation-Lifecycle.md`
- `orient-system-management/specifications/catalog/Testing-FE-02.md`
- `orient-system-management/specifications/catalog/phases/FE-02-Operation-Lifecycle.md`

The current permanent `documents/state-management.md`, `documents/blocking-operations.md` and `documents/testing.md` already establish the approved cache and operation contracts, including cancellation before invalidation, original session scope, resource dependencies and uncertain outcome handling. Keep them, all source/tests (especially `resourceRefresh.test.tsx`), design-system components/stories/fixtures, backend contracts and migrations. If a unique accepted requirement exists only in a retired file, transfer it to the appropriate permanent document first. Search the repository for references to retired paths and repair them. No new archive of superseded specs is needed.

## Manual replacement

File: `orient-system-management/specifications/README.md`

Preserve all existing content above `## Active Specifications`. Replace that section with:

```markdown
## Active Specifications

[Catalog FE-03 — Catalog Foundation](catalog/phases/FE-03-Catalog-Foundation.md) is active through code review. It establishes the protected Productos route, Catalog navigation, category contract boundary and feature-owned query-key conventions. FE-04 integrates Categories with real reads, writes, invalidation and reconciliation. The approved FE-01 design system and permanent FE-02 operation and cache guides remain authoritative.
```

## Keep unchanged before implementation

Root, Backend and Manager AGENTS.md; existing toolchain, package scripts, workflows and branch protection; backend code/contracts; permanent Manager guides until implementation is verified. The approved manual review process remains unchanged.

## Codex updates after implementation

- `documents/architecture.md`: actual route allowlist, navigation, feature boundary, role visibility and temporary availability policy; remove stale statements about only two protected destinations.
- `documents/state-management.md`: only if needed, record actual Catalog key hierarchy and the feature workflow boundary; preserve the approved cache and auth semantics.
- `documents/testing.md`: actual Catalog-focused tests and browser verification.
- Update the design-system guide only for an actual, justified public component change; do not duplicate permanent guides. Update `documents/README.md` only if a genuinely new guide is needed.

Keep FE-03 specs through independent review. Do not start FE-04, add root context files to Git or edit AGENTS.md unnecessarily.

## Branch and launch

With a clean or understood working tree, sync develop (no destructive reset) and create `feature-products/fe-03` from it. Run Codex with START-HERE.md and the separately supplied visual references. Use High reasoning. Feature PR targets develop; no automatic commits, pushes, PR changes, merges or deployment.
