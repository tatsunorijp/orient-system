# Manual context updates — FE-04

## Verified baseline

- PR #11 is merged to develop (merge commit `9cb8ab7ecbabae620834d4fd40d166c704f2759c`). Reviewed head: `c0ae19647c427e54a9517cf846e3a3aede29472a`.
- Develop at preparation: `4e1df7608cffd82b53d87df0939f60f9ddfe6621` (one later CI/documentation commit). Current workflows run Manager checks, Backend checks and Staging dry run on every opened, reopened or synchronized PR, regardless of paths. Preserve them. Do not assume old path filters are still in place.
- Final FE-03 Manager CI: 302 passing Vitest (23 files), 67 passing Playwright; static checks and both builds passed. Staging dry-run passed. Backend at initial FE-03 head: 281 passing tests; no BE code changes in FE-03.
- [Manager CI](https://github.com/tatsunorijp/orient-system/actions/runs/52672170611), [Staging CI](https://github.com/tatsunorijp/orient-system/actions/runs/52672170641).

## 1. Create the feature branch

Check `git status` first. Preserve any local changes. In the repository root, with a clean or understood tree:

```sh
git switch develop
git pull --ff-only origin develop
git switch -c feature-products/fe-04
```

If the branch already exists, inspect it instead of recreating it or resetting it. No direct pushes to protected branches. Target develop when you manually open the PR.

## 2. Copy only the context subtree

Extract the ZIP outside the repository. Copy **only** its `orient-system-management/` subtree into the repository root, merging directories (do not replace the existing entire directory). For example, from the repository root:

```sh
# Replace the path with the actual extracted package location.
cp -R /path/to/Orient-System-Catalog-FE-04/orient-system-management/. ./orient-system-management/
```

New files (all paths relative to repo root):

- `orient-system-management/specifications/catalog/Categories-Management.md`
- `orient-system-management/specifications/catalog/Categories-Cache-Reconciliation.md`
- `orient-system-management/specifications/catalog/Testing-FE-04.md`
- `orient-system-management/specifications/catalog/phases/FE-04-Categories-Management.md`

Keep START-HERE.md and MANUAL-UPDATES.md outside Git. Supply the latest approved `.fig` and the original `Orient-System-Productos-v14.html` to Codex by absolute path or attachment outside the repository. Suggested external folder: `~/Documents/Orient-system-context/FE-04/`. Do not copy prototype HTML/JS into src or public. References are distributed separately from the ZIP.

## 3. Retire only approved FE-03 context

After confirming the accepted FE-03 decisions are retained in permanent guides and source/tests, remove:

- `orient-system-management/specifications/catalog/Catalog-Foundation.md`
- `orient-system-management/specifications/catalog/Testing-FE-03.md`
- `orient-system-management/specifications/catalog/phases/FE-03-Catalog-Foundation.md`

Search for links to these paths and repair them. If a unique accepted rule is not yet permanent, transfer it before deletion. Keep all FE-03 source, runtime decoders, query factories and tests. Keep FE-02 resourceRefresh tests, operation guides, design-system stories/fixtures and all backend code/contracts. Do not delete root or Backend specifications unrelated to FE-03.

## 4. Replace only the active section of the specifications index

In `orient-system-management/specifications/README.md`, preserve everything above `## Active Specifications` and replace that section with:

```markdown
## Active Specifications

[Catalog FE-04 — Categories Management](catalog/phases/FE-04-Categories-Management.md) is active through code review. It delivers real BE-03 category reads and keyed CRUD, role-aware Spanish UI, server pagination, resource-scoped invalidation and explicit reconciliation using the approved FE-01/02/03 foundation. The permanent Manager architecture, state-management and blocking-operation guides and the backend Categories API contract remain authoritative. Products, media and menu integration are deferred.
```

## 5. Permanent documents to update after implementation

Codex updates only the relevant actual behavior in `orient-system-management/documents/architecture.md`, `state-management.md`, `blocking-operations.md` and `testing.md`. A small feature-specific permanent guide is acceptable if the concrete review/reconciliation contract needs a home; link it from `documents/README.md` and avoid repeating existing guidance. Update Manager README to describe the now functional Categories tab. Change design-system guide/stories only for justified component changes. Keep AGENTS.md, dependencies, branch rules, CI and backend unchanged unless a separately reported concrete blocker requires approval. Never describe an unimplemented or untested behavior as verified.

Keep the FE-04 specs until independent review approves them. Use the existing manual implement → review → high/medium fixes → revalidate → merge workflow. First staging deployment is a separate, manual decision after FE-04 review; do not deploy as part of this phase.
