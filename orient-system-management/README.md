# Orient System — Manager

The Manager is a React SPA for independent restaurant installations. It can check an existing session and display a protected dashboard placeholder. The [auth feature](src/features/auth/index.ts) can accept the sign-in response into the session query. Sign-in and sign-out controls remain pending.

## Local setup

For manual testing with both services, follow the [repository setup guide](../README.md#first-setup). Run `./dev setup` once from the repository root, then `./dev` or `./dev --login`. The commands below cover this package independently.

Use Node.js 26.13.0 (see [.node-version](.node-version)) and pnpm 10.34.10 (see [package.json](package.json)). If pnpm is unavailable, install it with `npm install --global pnpm@10.34.10`. Start from the repository root.

```sh
cd orient-system-management
pnpm install --frozen-lockfile
pnpm dev
```

Open `/login` at the URL printed by Vite to see the public placeholder without an API. Opening `/` redirects to `/dashboard`. Missing configuration produces a setup message with a retry button. Stop the server with Ctrl+C. The Manager has its own lockfile and requires no repository-wide install.

### Runtime configuration

For local session checks, copy the [public example](config.example.json) from the Manager directory. Keep an existing installation file if present.

```sh
mkdir -p public
cp -n config.example.json public/config.json
```

The ignored `public/config.json` contains one public setting, `apiBaseUrl`. Supply an absolute HTTPS origin without credentials, a path, query or fragment. Vite serves it at `/config.json` and copies it to `dist/config.json` at build time. Each installation must supply its own file. Check the file before distributing any build. Reload to pick up a changed origin after a successful load.

### Local HTTPS

The default HTTP development server supports public routes and mocked tests. The [local API](../orient-system-be/README.md#local-setup) runs at `https://localhost:8787` and allows exactly `https://localhost:5173`. For browser integration, use a locally trusted certificate for `localhost`, trust the local API certificate and keep both private keys outside the repository. Set these paths for the Manager dev command only.

```sh
MANAGER_TLS_CERT="$HOME/.certs/localhost.pem" \
MANAGER_TLS_KEY="$HOME/.certs/localhost.key" pnpm dev
```

HTTPS mode requires both files and a free port 5173. Preserve the hostname, secure cookies, TLS verification and CORS policy. The automated suite uses intercepted responses and requires no certificates, account or backend.

## Verification

Run these commands in `orient-system-management/`.

```sh
pnpm check
pnpm build
pnpm build:storybook
pnpm exec playwright install --only-shell chromium
pnpm test:e2e
```

- `pnpm check` runs strict TypeScript checks, ESLint, Prettier and Vitest. Use `pnpm test` for unit and component tests alone and `pnpm format` to apply formatting.
- `pnpm build` generates static assets in `dist/`. Rebuild after changes before testing the production bundle.
- Install the Chromium headless shell once and again after Playwright upgrades. On Linux, add `--with-deps` to install system dependencies.
- Run `pnpm storybook` for the local [component catalog](http://localhost:6006). Use its theme toolbar to switch between system, light and dark. Run `pnpm build:storybook` to refresh the isolated static catalog in `storybook-static/`.
- `pnpm test:e2e` serves the two builds on loopback ports 4173 and 4174. Keep both ports free. Tests cover application routes, session states, responsive navigation and component behavior in Chromium.

### Local troubleshooting

If macOS blocks Chromium during Mach port registration, record the launch error and any temporary local flags separately from the CI result. Keep the committed Playwright defaults. If file watcher limits interrupt live reload, rebuild the static catalog before running browser tests.

## Project guidance

- [Development instructions](AGENTS.md)
- [Permanent guides and technical decisions](documents/README.md)
- [Test coverage and CI](documents/testing.md)

Temporary requirements and review materials are grouped by feature in `specifications/`. When present, its README lists the available work.

Keep secrets, private installation settings and production data out of Git and the browser bundle.
