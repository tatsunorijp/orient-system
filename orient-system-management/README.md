# Orient System — Manager

The Manager is a React SPA for independent restaurant installations. The app uses a temporary heading to verify rendering, Tailwind CSS and the static build. It runs locally without a backend, credentials or installation settings.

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
pnpm build:storybook
pnpm exec playwright install --only-shell chromium
pnpm test:e2e
```

- `pnpm check` runs strict TypeScript checks, ESLint, Prettier and Vitest. Use `pnpm test` for component tests alone and `pnpm format` to apply formatting.
- `pnpm build` generates static assets in `dist/`. Rebuild after changes before testing the production bundle.
- Install the Chromium headless shell once and again after Playwright upgrades. On Linux, add `--with-deps` to install system dependencies.
- Run `pnpm storybook` for the local [component catalog](http://localhost:6006). Use its theme toolbar to switch between system, light and dark. Run `pnpm build:storybook` to refresh the isolated static catalog in `storybook-static/`.
- `pnpm test:e2e` serves the two builds on loopback ports 4173 and 4174. Keep both ports free. Tests cover the application smoke check and component behavior in Chromium.

The [Manager workflow](../.github/workflows/manager.yml) validates this package independently on pushes and pull requests that change the Manager or its workflow. It has read-only repository access and does not deploy.

### Phase 1 verification

On macOS with the pinned toolchain, a clean frozen installation preserved the lockfile. `pnpm check` passed with one component test and `pnpm build` produced the static bundle. The Playwright smoke test passed with temporary Chromium launch arguments `--single-process --no-zygote`. The local execution environment blocked the default Chromium launch during macOS Mach port registration. The repository retains Playwright's default launch settings. [Manager validation](https://github.com/tatsunorijp/orient-system/actions/runs/51614330721) passed for commit `4da6a8a` with default Chromium settings.

### Design system verification

The frozen install, `pnpm check`, application and catalog builds and Storybook startup smoke check passed locally. Chromium needed the temporary macOS workaround described above for the application and catalog tests. The static catalog build reports a large chunk warning. Local file watcher limits can affect live reload. Run a fresh static build for reproducible browser testing.

## Project guidance

- [Development instructions](AGENTS.md)
- [Documentation index](documentation/README.md)

Keep secrets, private installation settings and production data out of Git and the browser bundle.
