# Testing and verification

## Foundation tooling

Use Vitest for unit tests and React Testing Library for component tests. Use Playwright for browser-level tests. Configure the minimal harness needed to verify the scaffold; do not implement business or design-system test suites in Phase 1. Keep later Storybook tooling and visual regression out of this phase.

Colocate unit and component tests using `.test.ts` or `.test.tsx`. Keep browser tests in `e2e/`. Use accessible role/name queries and assert observable behavior rather than component internals. Avoid arbitrary sleeps. Use fictional fixtures, controlled clocks when needed, and isolated local resources. Never test mutations against production.

## Scripts

- `pnpm check`: typecheck, lint, format check and unit/component tests; fail on any failed check.
- `pnpm build`: production Manager bundle.
- `pnpm dev`: local development server.
- `pnpm test:e2e` runs Playwright against the existing production build. Run `pnpm build` first. The smoke test checks the page title, visible heading and a computed Tailwind layout rule in Chromium.

See the [setup instructions](../README.md) for browser installation. Vitest uses jsdom with Testing Library matchers and automatic cleanup after each test. Vitest only collects tests under `src/`, so Playwright tests run separately.

## CI

The [Manager workflow](../../.github/workflows/manager.yml) runs on changes to the Manager package or its workflow. It uses read-only repository permissions, installs from the frozen lockfile, runs `pnpm check`, builds the application and tests the build in Chromium. It runs independently of backend validation and has no deployment step.

Document verified commands, failures and checks not executed. Do not report unexecuted checks as passing.
