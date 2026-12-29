# Manual context updates — after FE-01 merge, before FE-02

Reference: approved PR #9 head `3a581be29023fa6466c7145995a6233224a10b50`. The PR was still open when this package was prepared. Merge into develop first, then inspect the actual merged tree. Do not delete temporary material from unmerged work.

## Add

Copy the package's `orient-system-management/` subtree into the repository root. The three files are new and do not replace existing source or permanent guides. Keep START-HERE.md and this manual outside the repository.

## Retire

All paths below are relative to the repository root. Remove these FE-01-only context files after checking the approved implementation and permanent guides still contain accepted decisions:

- `orient-system-management/specifications/START-HERE.md`
- `orient-system-management/specifications/catalog/phases/FE-01-Design-System.md`
- `orient-system-management/specifications/catalog/Design-System.md`
- `orient-system-management/specifications/catalog/Testing-FE-01.md`

The permanent design-system and testing guides were updated by FE-01, including native loading dialog sizing/focus, visual references, local image preview ownership and pagination behavior. Keep them, all components, stories, browser fixtures, regression tests and backend documentation/migrations. If any remaining unique accepted requirement is found only in a retired file, transfer it to the responsible permanent guide before removal. Search references to the removed paths and repair them; do not archive superseded specs in Git. No need to copy the Figma or V14 HTML into the repo.

## Manual replacement

File: `orient-system-management/specifications/README.md`

Keep the existing document intact up to `## Active Specifications`. Replace that final section with the following exact text:

```markdown
## Active Specifications

[Catalog FE-02 — Operation Lifecycle & Loading](catalog/phases/FE-02-Operation-Lifecycle.md) is active through code review. It delivers session-bound blocking operations and explicit same-key recovery using the existing transport, authentication and design-system primitives. Catalog navigation belongs to FE-03; category management belongs to FE-04. The approved FE-01 components and permanent design-system guide are the visual baseline.
```

## Keep unchanged for now

- Root, Backend and Manager AGENTS.md. The existing phased workflow remains unchanged.
- Backend specifications and permanent idempotency/API documents. No backend contract changes required.
- Manager design-system guide, state-management guide, testing guide, architecture guide and package README. Do not describe unimplemented FE-02 behavior as already delivered.
- GitHub workflow definitions, branch protection and build scripts. Preserve the approved FE-01 corrections.

## Codex updates after implementation

The implementation task must update the relevant sections of `orient-system-management/documents/state-management.md` and `documents/testing.md` with actual consumer API, keyed recovery, generation ownership, reconciliation, retention and test results. The current private-operation guidance says never replay automatically and reconcile before a new submission; preserve that rule while documenting the explicit same-key retry exception for opted-in business writes. Keep Access behavior unchanged. Update the design-system guide only if its public behavior actually changes. Add a concise permanent operations guide only if it makes the existing state-management guide easier to navigate; link it from the documents index. Avoid duplicate guidance and preserve relevant links. The temporary FE-02 files stay until independent review approves the phase.

## Branch

After merging PR #9 into develop, sync the local develop branch and create `feature-products/fe-02` from it. Do not start from main. Do not overwrite unrelated local changes. The review PR must target develop. Use START-HERE.md as the initial Codex prompt. No automatic publishing or deployment.
