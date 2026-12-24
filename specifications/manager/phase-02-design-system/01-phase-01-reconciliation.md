# Phase 1 reconciliation

Temporary execution instructions. Do not copy this file verbatim into permanent documentation.

## Findings from the reviewed commit

- `orient-system-management/documentation/phase 1/` contains `README.md`, `architecture.md`, `coding-standards.md`, `state-management.md`, `testing.md` and `implementation-plan.md`.
- Manager `AGENTS.md` and `README.md` point to missing `documentation/README.md` and `documentation/implementation-plan.md`. Links inside the moved documents also use the wrong relative depth (Manager README, root specifications, workflow and general architecture).
- Manager README states that GitHub Actions is pending. The exact reviewed commit `4da6a8ada07ccd1c9fe5533720a9118ef8b7ea73` subsequently passed [Manager validation](https://github.com/tatsunorijp/orient-system/actions/runs/51614330721), including Chromium E2E with the committed configuration. It already records a local macOS Chromium launch restriction; preserve that distinction and do not imply it was fixed locally.
- Architecture boundaries are documented but not enforced by lint. There were no feature or design-system modules yet; add targeted enforcement when introducing the first real boundary in Phase 2.
- The general architecture already replaced shadcn/ui with the Manager's own design system and documented independent Manager/backend lockfiles. Do not revert this correction.
- No architectural rewrite, dependency upgrade or deployment is required to fix Phase 1.

## 1. Reconcile temporary and permanent material

The old Phase 1 input documents were temporary execution context. Extract and maintain only the durable, approved rules that remain useful during development. Do not create parallel authoritative copies organized by phase.

Suggested lasting structure (reuse an equivalent existing structure if the checkout has changed):

```text
orient-system-management/
├── AGENTS.md
├── README.md
└── documentation/
    ├── README.md
    ├── architecture.md
    ├── coding-standards.md
    ├── state-management.md
    └── testing.md
```

Use the existing Phase 1 text as input, not as immutable final artifacts. Retain feature-based dependencies, TypeScript and React standards, state ownership, independent installations, future Cloudflare Workers Static Assets hosting, and CI/testing conventions. Remove outdated Phase 1 task lists, provisional notes and repeated instructions from permanent guidance. Keep future-phase choices marked as planned where not implemented. The current Phase 2 inputs belong under the temporary specifications area, not the permanent documentation index.

`implementation-plan.md` is a completed execution plan, not a lasting coding standard. Do not leave a live AGENTS.md or README dependency on it. Preserve historical material until reconciliation is verified; retire the old `documentation/phase 1/` copies from the active documentation once their useful contents are preserved. If historical plans are retained during review, keep them in a clearly temporary specifications area, not in the active documentation index. Do not delete other project specifications. The user can remove temporary execution material after reviewing the work.

## 2. Repair all references

- Manager `AGENTS.md`: link to `documentation/README.md`; remove stale mandatory link to `documentation/implementation-plan.md`. Reference applicable temporary specifications only when relevant to the current task.
- Manager `README.md`: link to `AGENTS.md` and `documentation/README.md`; remove the dead Phase 1 plan link. Document actual commands and results.
- `documentation/README.md`: link to lasting documents from its own directory; Manager README is `../README.md`, repository specifications are `../../specifications/`.
- `documentation/testing.md`: Manager README is `../README.md`; CI workflow is `../../.github/workflows/manager.yml`.
- References to the general architecture from a file directly under `documentation/` are `../../specifications/all/Architecture.md`. Recalculate relative paths for any deeper directories added later.
- Search the repository for old paths, references to `phase 1`, `documentation/implementation-plan.md`, and `pending` verification claims. Verify relative Markdown links and anchors against existing files; do not rewrite unrelated historical references unnecessarily.

Keep the Manager and any future design-system AGENTS.md concise, using contextual links rather than embedding all the documentation.

## 3. Update the verification record

The recorded local run passed the frozen install, `pnpm check`, and `pnpm build`. The local E2E run needed temporary Chromium flags due to a macOS Mach port registration restriction. Do not permanently add those flags. CI run `51614330721` passed with the committed defaults; update the stale pending statement with this evidence. If the checkout is newer, report the latest relevant verification separately.

Run a clean frozen install and baseline checks before Phase 2 changes where the environment permits. Check that there are no missing links or broken commands. Keep backend workflow and dependencies untouched. No remote provisioning, deployment, or production credentials.
