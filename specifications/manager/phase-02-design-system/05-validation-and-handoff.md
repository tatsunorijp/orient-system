# Validation, documentation and handoff

Temporary execution context. Acceptance depends on verified results, not on creating the maximum number of files.

## 1. Architecture guardrails

When `src/design-system/` is introduced, add a targeted automated import-boundary rule (for example ESLint `no-restricted-imports` with patterns covering the actual relative paths and configured aliases, or a narrowly scoped boundary tool if justified). Design-system runtime code must not import `app`, `features`, feature-specific APIs or backend code. Ensure `shared` remains independent of design-system, app and features when that directory is introduced. Do not create empty feature folders to demonstrate a rule. Check both alias and relative imports, including type-only imports; document what is and is not enforced. Avoid a large new lint dependency just for nonexistent layers. Verify that a deliberately prohibited representative import fails lint, then remove the test violation. Keep Phase 1 lint checks and no-warning policy intact.

## 2. Testing strategy

- Vitest + React Testing Library: assert observable component behavior via accessible names and roles. Cover public variants, disabled/read-only behavior where present, labels/errors, keyboard events and selection. Do not rely exclusively on snapshots or class-string assertions.
- Theme tests: effective mode, explicit preference, OS changes in system mode if implemented, storage failure, shared CSS scope and portal inheritance. Restore document state between tests; do not use jsdom as proof of browser-computed styles.
- Composite tests: Modal/Alert close paths, confirm/cancel semantics and callback invocation, optional actions, focus capture/restoration, keyboard traversal; Toast announcements/dismissal; Tabs, Switch and Multi-select keyboard behavior. Use actual browser tests for interactions that jsdom cannot faithfully verify.
- Storybook: compare representative variants to Figma in both themes, check controls/interactive stories, inspect narrow and wide viewports, verify text and icon contrast and focus. Record mismatches with Figma nodes. Automated accessibility checks are useful when a compatible tool can be integrated, but do not replace keyboard and visual review. Do not claim automated visual regression unless actually configured and executed; manual comparison is acceptable in this increment.
- Preserve the production app smoke test. Add focused browser-level theme/composite coverage using a local Storybook preview/build or an isolated test harness where warranted; avoid a new application route or permanent demo screen. Confirm actual CSS computed values in a real browser. Do not introduce login/API test flows.

## 3. CI and commands

Preserve independent `orient-system-management` tooling and existing `manager.yml` validation. Extend validation to the actual new artifacts (including Storybook static build and any added browser test script). Keep `contents: read`, frozen lockfile, pinned toolchain, bounded timeouts and no deployment. Ensure all Manager source, tests and story files are checked by appropriate lint/type/format tooling. If Storybook output is generated, ignore it in Git and tooling as appropriate. Do not alter backend workflows or versions.

Run from `orient-system-management/`:

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm build
pnpm build:storybook
pnpm exec playwright install --only-shell chromium
pnpm test:e2e
```

Use the actual Storybook script name if different. Run any additional browser/accessibility test command explicitly and include it in CI if it is part of acceptance. A Linux runner may need `--with-deps` for Chromium as in the existing workflow. Record if network, browser sandbox, dependency or Figma access prevents a check. Do not permanently weaken browser flags because of a local execution restriction. A local build is not a deployed or production-ready environment.

## 4. Permanent documentation generated from the implementation

The input packet is temporary. Keep only useful, stable and factual guidance in the final repository, after Phase 1 reconciliation. Recommended concise structure:

```text
orient-system-management/
├── AGENTS.md
├── README.md
├── documentation/
│   ├── README.md
│   ├── architecture.md
│   ├── coding-standards.md
│   ├── state-management.md
│   ├── testing.md
│   └── design-system/
│       ├── README.md          # index, Figma source, actual public entry points
│       ├── tokens.md          # actual names, mapping and CSS/Tailwind usage
│       ├── theming.md         # actual theme API, resolution and behavior
│       └── components.md      # actual usage conventions and Storybook reference
└── src/design-system/AGENTS.md
```

Combine documents if a smaller organization is sufficient. Add a separate Figma mapping document only if the real audit warrants it; do not duplicate every token value or every prop already represented by CSS, code and stories. Link the Figma source and actual public entry points; describe the workflow for adding/modifying a token or component and how to validate both themes. Record implementation decisions and discrepancies, marking incomplete items. Do not claim unimplemented APIs are available. Update Manager README with actual Storybook commands and results, and the documentation index with valid links. Reference Figma only for the task-relevant nodes; avoid loading a full component library for every coding request.

Write a small `src/design-system/AGENTS.md` with module-specific rules: follow parent/repository instructions, verify source in Figma for visual changes, use semantic tokens, preserve theme inheritance, avoid business dependencies, maintain accessibility, stories and tests, and link to the relevant durable docs. Do not duplicate all parent rules, embed token tables or link to this temporary packet. Update the parent AGENT only as needed; it remains a concise routing file. Ensure every Markdown link resolves from its real location. Do not create new permanent phase-plan documents or make the build depend on this folder. Temporary context may be removed after review.

## 5. Completion checklist

- [ ] Phase 1 docs reconciled, obsolete links fixed, CI record updated accurately.
- [ ] Actual Figma inventory and mode/alias mappings verified; missing values and conflicts explicitly recorded.
- [ ] Verified token foundations and theme behavior work in the real browser and Tailwind; no guessed visual values.
- [ ] Approved components implemented, with independent accessible public APIs and appropriate stories/tests; any blocked components listed separately.
- [ ] Storybook works locally and builds without deployment; it uses the same styles and themes as the Manager.
- [ ] Architecture boundaries enforced where applicable; Phase 1 app remains buildable and backend untouched.
- [ ] Frozen install, typecheck, lint, format check, unit/component tests, production build, Storybook build and relevant Playwright tests executed successfully, or failures/unverified checks explicitly reported.
- [ ] Lasting documentation and contextual AGENTS.md reflect implemented behavior; temporary documents are not treated as permanent dependencies.
- [ ] No login, routing, HTTP integration, business features, new global state store, Figma modifications, deploy or remote provisioning.

## 6. Final report for the user

Report changed files, decisions and dependencies, Figma source/evidence and component coverage (implemented/blocked), commands and actual results, remaining limitations, and whether Phase 2 meets its criteria. Distinguish independent tooling completion from visual completion if Figma access is limited. State what remains deferred to Phase 3/4. No remote action or claim of CI success unless actually executed or observed for the relevant revision. Do not commit or push unless asked.
