# Foundation — Phase 1

This is the review record for the initial Manager scaffold. The [Manager README](../README.md) contains current setup instructions.

## Scope and acceptance

- Initialize React, Vite, strict TypeScript and Tailwind CSS in the Manager package with a pinned toolchain and an independent pnpm lockfile. A clean frozen install must leave the lockfile unchanged.
- Render a neutral heading and verify the production build, including a computed Tailwind layout rule in Chromium. Include a component smoke test.
- Configure ESLint, Prettier, Vitest, React Testing Library and Playwright. Provide local development, validation and production build commands.
- Run Manager validation independently with read-only permissions. Keep backend dependencies and CI unchanged. Produce a static build without provisioning or deployment.
- Record the [module boundaries](../documents/architecture.md), [coding standards](../documents/coding-standards.md) and [state ownership](../documents/state-management.md). Verify the documentation links.

## Recorded results

At commit `4da6a8a`, the frozen installation on macOS preserved the lockfile. `pnpm check` passed with one component test and `pnpm build` produced a static bundle. Local Chromium required temporary `--single-process --no-zygote` flags after macOS blocked Mach port registration. [Manager validation](https://github.com/tatsunorijp/orient-system/actions/runs/51614330721) passed with the committed default Chromium settings.

## Original scope boundaries

The original plan reserved themes, components and Storybook for Phase 2. It placed routing, layouts, query providers, the HTTP client, runtime configuration and session boundaries in Phase 3. Login UI, protected routes, real authentication and feature-level browser tests were reserved for Phase 4. Verify current scope before starting any follow-up.
