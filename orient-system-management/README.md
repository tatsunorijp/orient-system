# Orient System — Manager

The Manager is a React SPA for independent restaurant installations. Phase 1 provides a temporary heading to verify rendering, Tailwind CSS and the static build. It runs locally without a backend, credentials or installation settings.

## Local setup

Use Node.js 26.13.0 (see [.node-version](.node-version)) and pnpm 10.34.10 (see [package.json](package.json)). If pnpm is unavailable, install it with `npm install --global pnpm@10.34.10`. Run the following from the repository root.

```sh
cd orient-system-management
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed by Vite. The page should show **Orient System Manager**. Stop the server with Ctrl+C. The Manager has its own lockfile and requires no repository-wide install.

## Verification

Run these commands in `orient-system-management/`.

```sh
pnpm check
pnpm build
pnpm exec playwright install --only-shell chromium
pnpm test:e2e
```

- `pnpm check` runs strict TypeScript checks, ESLint, Prettier and Vitest. Use `pnpm test` for component tests alone and `pnpm format` to apply formatting.
- `pnpm build` generates static assets in `dist/`. Rebuild after changes before testing the production bundle.
- Install the Chromium headless shell once and again after Playwright upgrades. On Linux, add `--with-deps` to install system dependencies.
- `pnpm test:e2e` starts and stops a Vite preview server on `127.0.0.1:4173`. Keep this port free. The test verifies the page title, heading and Tailwind layout.

The [Manager workflow](../.github/workflows/manager.yml) validates this package independently on pushes and pull requests that change the Manager or its workflow. It has read-only repository access and does not deploy.

### Phase 1 verification

On macOS with the pinned toolchain, a clean frozen installation preserved the lockfile. `pnpm check` passed with one component test and `pnpm build` produced the static bundle. The Playwright smoke test passed with temporary Chromium launch arguments `--single-process --no-zygote`. The local execution environment blocked the default Chromium launch during macOS Mach port registration. The repository retains Playwright's default launch settings. The GitHub Actions run is pending.

## Project guidance

- [Development instructions](AGENTS.md)
- [Documentation index](documentation/README.md)
- [Phase 1 scope and acceptance criteria](documentation/implementation-plan.md)

Keep secrets, private installation settings and production data out of Git and the browser bundle.
