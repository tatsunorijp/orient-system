# Phase 1 — Foundation

The foundation establishes the project structure, toolchain, development conventions and a minimal application. See the [Manager README](../../../orient-system-management/README.md) for setup and verification results.

## Implementation scope

1. Inspect the current `orient-system-management/` directory and repository instructions. Preserve existing changes and the independent backend workspace. Apply the approved Markdown files.
2. Initialize React + Vite + strict TypeScript in the existing Manager directory. Pin compatible Node.js, pnpm and dependency versions after checking current compatibility. Keep the Manager's own package manifest and lockfile. Do not introduce a root workspace or alter the backend dependencies.
3. Configure Tailwind CSS, ESLint, Prettier, Vitest and React Testing Library. Prepare Playwright tooling and a scaffold smoke test if included; document its setup. Do not install future-phase runtime packages merely to anticipate later features.
4. Establish the minimal app entry point, necessary configuration and a neutral temporary screen for verifying compilation and rendering. Use the target architecture as a reference; create directories only as needed. Do not scaffold empty business features or implement speculative styles.
5. Define `pnpm dev`, `pnpm check` and `pnpm build`. Add real smoke coverage and a dedicated Manager CI workflow. Use frozen installations, least-privilege permissions and no deployment. Preserve the existing backend CI.
6. Document actual setup, versions, commands and verification results in README. Keep deployment compatibility with independent Cloudflare Workers Static Assets installations in mind, but do not provision or deploy resources.

## Acceptance criteria

- Clean, reproducible installation using the committed Manager lockfile.
- Strict TypeScript and working Tailwind integration; minimal React app renders.
- `pnpm check` and `pnpm build` pass; relevant scaffold tests actually run.
- Manager CI validates its own package without changing backend CI.
- Approved architecture and concise AGENTS.md are in place; documentation links resolve.
- No business features, guessed visual tokens, authentication implementation or customer-specific rules.
- Report files changed, commands executed, decisions made and any failures or unverified checks.

## Explicitly out of scope

Phase 2: Figma audit, tokens, theme provider, UI components, Storybook, design-system instructions and detailed visual documentation.

Phase 3: application router, layouts, query provider, HTTP client, API integration, runtime configuration and session boundaries.

Phase 4: login UI, protected routes and real backend authentication, plus feature-level E2E tests.

Localization, form libraries and icon selection remain planned decisions for the relevant later work. Do not add Redux, Zustand or a ready-made visual library in Phase 1.

## Decisions and repository reconciliation

- Confirm the foundation stack and feature-based architecture. Exact compatible package versions are an implementation decision, not fixed by this proposal.
- Maintain the Manager documentation under `documentation/` as requested, without renaming the backend's `documents/` directory.
- The [general architecture](../../all/Architecture.md) records the decision to use Tailwind CSS and the Manager's own components.
- The existing Manager AGENTS.md already specifies React Router and TanStack Query. Preserve these planned tools while deferring their integration until Phase 3. No additional state store is necessary now; Redux Toolkit remains a future option.
