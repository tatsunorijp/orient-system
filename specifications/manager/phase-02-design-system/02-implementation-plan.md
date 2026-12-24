# Phase 2 — implementation plan

Temporary execution context. The goal is a usable and tested Design System, not an application feature or deployed site.

## Confirmed foundation and decisions

- React, strict TypeScript, Vite, Tailwind CSS, pnpm, ESLint, Prettier, Vitest, React Testing Library and Playwright are the existing baseline. The current Manager uses Tailwind v4. Preserve compatible pinned versions and its independent lockfile; verify the current manifest before installing new tooling.
- Use our own visual components and tokens. Do not introduce shadcn/ui, Material UI or another ready-made visual library. A small accessible headless primitive or utility is acceptable only when it meets a concrete need and is justified, compatible and documented; it must not determine our visual style.
- No Redux, Zustand or new global store. Theme preference is simple shared UI state; use React Context where a provider is useful and CSS variables for visual resolution.
- Figma is the reference for visual values and variants. Reuse components across restaurants; do not hardcode Orient Food business rules or customer data.
- Maintain static SPA compatibility with future Cloudflare Workers Static Assets hosting. Deploy nothing in Phase 2 (including Storybook). No Wrangler setup, DNS, provisioning, deployment pipelines or remote environments.

## Work sequence

### A. Baseline and reconciliation

Complete `01-phase-01-reconciliation.md`. Record the existing verification state. Preserve the neutral app scaffold unless a small change is necessary to integrate the design-system stylesheet or demonstrate theme behavior. Keep the existing smoke test useful; do not replace it with assertions unrelated to its original purpose.

### B. Figma audit

Follow `03-figma-audit-and-tokens.md`. Verify the actual Components page, variables, styles, variants and relevant screen usages. Create a working inventory and mapping with evidence. Separate confirmed, missing and conflicting items. No blind recreation or invented styling. If full evidence is unavailable, proceed only with independent tasks and verified subsets; report exact blockers.

### C. Foundations

Introduce primitive and semantic tokens, theme resolution and a public foundation API as appropriate. Establish Tailwind v4 integration and theme behavior; verify both modes before building all components. Create directories only when they contain a real responsibility. Suggested structure:

```text
orient-system-management/
├── .storybook/                # local tooling
├── documentation/design-system/ # lasting guidance based on implementation
└── src/
    ├── design-system/
    │   ├── AGENTS.md
    │   ├── index.ts           # deliberate exports, if useful
    │   ├── tokens/
    │   ├── themes/
    │   ├── icons/
    │   └── components/
    ├── app/
    ├── main.tsx
    └── styles.css             # integrates Tailwind and design-system styles
```

Prefer CSS for primitive tokens, semantic mappings and theme scopes. A component may have its own stylesheet when it improves clarity; no second styling system or parallel token registry. A root alias is optional, not a goal; configure consistently across TS, Vite, testing and Storybook only if needed.

### D. Storybook and components

Configure Storybook for React/Vite as a local catalog and build artifact. Use the actual package compatibility matrix (React, Vite, Node, TypeScript, Tailwind and Vitest) before choosing compatible versions; do not force peer dependencies or replace the existing toolchain just to install an addon. If an incompatibility prevents adoption, document it and keep the Phase 2 scope explicit rather than substituting an unrelated library silently.

Implement the verified inventory in dependency order, starting with foundations and primitive controls, then composite feedback/overlay components. Each component must be accessible, theme-aware, reusable and testable; see `04-components-and-storybook.md`.

### E. Validation and documentation

Complete `05-validation-and-handoff.md`. Enforce the real design-system boundary, update the Manager CI for local verification of the catalog, and maintain lasting documentation derived from the implemented API. Keep the neutral app and Storybook build independently valid. Do not add permanent copies of this execution context.

## Scope exclusions

- No login UI, password recovery flow or authentication/session implementation.
- No application routing, protected layouts, TanStack Query, HTTP client, API calls or runtime installation configuration (Phase 3+).
- No product, category, order, dashboard, business-hours or settings functionality; no complete Sidebar or business screens. A reusable SidebarItem may be implemented if verified in Figma.
- No full localization setup, form management library, business-specific validation, offline support, WhatsApp or AI.
- No changes to backend implementation, backend lockfile or backend CI. No repository-wide workspace migration.
- No edits to Figma, no new visual designs, no deploy, no automatic commit or push.

Small decisions needed to implement confirmed components may be documented with rationale; changes to visible design, behavior that affects product requirements, or architectural stack choices require explicit approval or a reported unresolved item. Complete usable verified increments rather than approximating missing design inputs.
