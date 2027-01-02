# Orient System — Manager

The Manager is a React SPA for independent restaurant installations. Sign in with an active account, open the protected dashboard and select the sidebar profile to view your account, switch themes or sign out. The interface is in Spanish.

## Local setup

For manual testing with both services, follow the [repository setup guide](../README.md#first-setup). Run `./dev setup` once from the repository root, then `./dev` or `./dev --login`. The commands below cover this package independently.

Use Node.js 26.13.0 (see [.node-version](.node-version)) and pnpm 10.34.10 (see [package.json](package.json)). If pnpm is unavailable, install it with `npm install --global pnpm@10.34.10`. Start from the repository root.

```sh
cd orient-system-management
pnpm install --frozen-lockfile
pnpm dev
```

Opening `/` redirects to `/dashboard`. The sign-in page at `/login` and protected routes `/dashboard`, `/products` and `/account` require the installation configuration and API. In [Productos](documents/architecture.md#catalog), verified staff open Menú by default. They can filter the complete menu, browse the paginated product and category lists and inspect details. Owners and admins can maintain the catalog and [order the menu](documents/blocking-operations.md#menu-ordering). If a write cannot be confirmed, use the [recovery instructions](documents/blocking-operations.md#category-outcomes) and check for possible effects before starting another change. A missing configuration offers setup retry. Unknown routes work independently. Use the HTTPS setup below for real sessions. Stop the server with Ctrl+C. The Manager has its own lockfile and requires no repository-wide install.

### Runtime configuration

For local authentication, copy the [public example](config.example.json) from the Manager directory. Keep an existing installation file if present.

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
- `pnpm test:e2e` serves the Manager and Storybook builds on loopback ports 4173 and 4174 and the isolated React test fixture on 4175. Keep all three ports free. Tests cover sign-in, protected routes, the read-only account, theme persistence, sign-out, responsive navigation and component behavior in Chromium. Also follow the [local HTTPS smoke test](documents/testing.md#local-https-smoke-test) for cookie delivery.

The [staging runbook](../orient-system-be/documents/staging.md) covers the separate, sanitized staging build, both configuration templates and the offline dry run. The [future full-stack suite](../specifications/peding-automated-integration-tests.md) is separate from the current intercepted browser tests.

### Local troubleshooting

If macOS blocks Chromium during Mach port registration, record the launch error and any temporary local flags separately from the CI result. Keep the committed Playwright defaults. If file watcher limits interrupt live reload, rebuild the static catalog before running browser tests.

## Project guidance

- [Development instructions](AGENTS.md)
- [Permanent guides and technical decisions](documents/README.md)
- [Test coverage and CI](documents/testing.md)

Temporary requirements and review materials are grouped by feature in `specifications/`. When present, its README lists the available work.

Keep secrets, private installation settings and production data out of Git and the browser bundle.
