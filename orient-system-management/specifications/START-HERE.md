# Codex — Catalog FE-01

Implement **Catalog FE-01 — Design System Components** only. Follow the repository and Manager `AGENTS.md`.

Use `orient-system-management/specifications/catalog/phases/FE-01-Design-System.md` as the entry point. Read its referenced files selectively. The inspected develop baseline is `196bcff3bec51655c7fc6ae8b51a8b02b6335378`; check the current develop before starting. Work on `feature-products/fe-01` branched from develop, not main. Preserve unrelated changes. If the branch already exists, inspect its state rather than resetting it.

The user will provide the exact `Orient-System(10).fig` and `Orient-System-Productos-v14.html` as local reference files. Inspect the relevant current Figma masters and paired screen instances, including light/dark variants. Use the HTML for layout and interaction intent, not for production code or business rules. Keep these raw references outside the tracked application tree. If a Figma value cannot be verified, record the gap rather than inventing tokens or claiming fidelity.

Audit existing components first. Reuse and extend them before creating new ones. Implement the missing reusable presentation components and the approved visual loading dialog. Maintain native semantics, accessibility, keyboard/focus behavior, responsive layouts and the current theme. Keep Storybook stories focused on individual components. Write meaningful unit/component and real-browser tests. Do not introduce a new UI library, drag-and-drop framework, global store or network behavior.

Use the current Manager scripts and pinned tooling. Run focused tests during development and the final Manager CI-equivalent gate once: `pnpm check`, `pnpm build`, `pnpm build:storybook`, `pnpm test:e2e` (install the pinned Chromium shell only if needed). Report actual results and Figma evidence. Update permanent design-system and testing guides with the real component contracts and record the active specification in its index.

Do not implement FE-02 operation orchestration, FE-03 routes, FE-04 category CRUD, product/menu/media features, API integration, backend changes or deployment. Do not change GitHub workflows or branch protection in this task. Report CI configuration discrepancies separately. Do not commit, push, open/merge PRs or deploy automatically. The intended review PR targets develop. Only develop may promote to main via PR.
