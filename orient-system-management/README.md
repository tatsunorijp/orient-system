# Orient System — Manager

The Manager is a React SPA for independent restaurant installations. The app uses a temporary heading to verify rendering, Tailwind CSS and the static build. It runs locally without a backend, credentials or installation settings.

## Local setup

Use Node.js 26.13.0 (see [.node-version](.node-version)) and pnpm 10.34.10 (see [package.json](package.json)). If pnpm is unavailable, install it with `npm install --global pnpm@10.34.10`. Start from the repository root.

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

### Local troubleshooting

If macOS blocks Chromium during Mach port registration, record the launch error and any temporary local flags separately from the CI result. Keep the committed Playwright defaults. If file watcher limits interrupt live reload, rebuild the static catalog before running browser tests.

## Project guidance

- [Development instructions](AGENTS.md)
- [Permanent guides and technical decisions](documents/README.md)
- [Test coverage and CI](documents/testing.md)

Temporary requirements and review materials are grouped by feature in `specifications/`. When present, its README lists the available work.

Keep secrets, private installation settings and production data out of Git and the browser bundle.
