# Orient System

Run the [Manager](orient-system-management/README.md) and [backend](orient-system-be/README.md) together for manual testing. Each checkout has its own fictional installation, signing secret and local D1 database. No Cloudflare account, deployment credentials or production data are needed.

## First setup

Use a macOS or Linux terminal at the repository root. Install Node.js 26.13.0, pnpm 10.34.10 and OpenSSL. If you use nvm, run `nvm install 26.13.0` and `nvm use 26.13.0`. Install pnpm with `npm install --global pnpm@10.34.10` if needed.

```sh
./dev setup
./dev --check
```

Setup installs both packages from their own lockfiles, downloads Playwright Chromium, creates missing local settings and applies pending migrations to the local demo database. Confirm the local migration prompt if shown. Run setup again after pulling new dependencies or migrations. It preserves existing settings and accounts.

The check starts both services, verifies HTTPS, the Manager configuration and the API's credentialed CORS headers, then stops. A signed-out session should return HTTP 401 with `UNAUTHENTICATED`. This check needs no account or browser window.

## Daily use

Run one command at a time. Close the Manager tab or press Ctrl+C to stop both services.

| Command           | What opens                                                                 |
| ----------------- | -------------------------------------------------------------------------- |
| `./dev`           | A fresh Chromium window with the Manager sign-in form.                     |
| `./dev --login`   | The protected dashboard after you enter local credentials in the terminal. |
| `./dev --servers` | Both servers without a browser. Use Ctrl+C to stop them.                   |

The Manager runs at [https://localhost:5173](https://localhost:5173) and the API at [https://localhost:8787](https://localhost:8787). Keep the `localhost` hostname and both ports for cookie and origin checks. The API has no home page.

The launcher creates a temporary localhost certificate. Only the Chromium profile it starts accepts that specific key automatically. It leaves the system trust store alone. Each run starts with fresh browser storage. The database persists in `orient-system-be/.wrangler/state/`.

### Create a test account once

To test protected screens, stop the servers and run `./dev user` in an interactive terminal.

1. Check that the target is `demo / local / DB / demo-local`. Enter the database ID from [wrangler.json](orient-system-be/wrangler.json), currently `11111111-1111-4111-8111-111111111111`.
2. Use a fictional email such as `owner@example.com` and a display name such as `Alex Rivera`. Choose `owner` for the first account.
3. Enter a unique local password twice. Keep it private. There is no shared default password.

Run `./dev` and enter the email and password in the browser. Alternatively, `./dev --login` prompts in the terminal and fills the same form. Both use the local API and enter the dashboard from the validated sign-in response. Select your profile to review the account, change the theme or sign out. Reload a protected page to test cookie restoration.

## Manual startup in two terminals

Use this option for your usual browser or to debug the processes independently. Supply a browser-trusted certificate for `localhost` and its private key outside the repository. These examples use `$HOME/.certs/localhost.pem` and `$HOME/.certs/localhost.key`. You can also pass those two paths as `MANAGER_TLS_CERT` and `MANAGER_TLS_KEY` to `./dev --servers` to start both together.

Complete `./dev setup` once, or follow the [backend setup](orient-system-be/README.md#local-setup) and [Manager setup](orient-system-management/README.md#local-setup) separately. The backend requires a unique `BETTER_AUTH_SECRET` in `orient-system-be/.dev.vars`. The Manager requires a copy of [config.example.json](orient-system-management/config.example.json) at `orient-system-management/public/config.json`. The Manager copies this public file into builds. Check the API address before distributing a build.

Start the API from the repository root in the first terminal.

```sh
cd orient-system-be
pnpm dev --local --port 8787 \
  --https-cert-path "$HOME/.certs/localhost.pem" \
  --https-key-path "$HOME/.certs/localhost.key"
```

Start the Manager from the repository root in the second terminal.

```sh
cd orient-system-management
MANAGER_TLS_CERT="$HOME/.certs/localhost.pem" \
MANAGER_TLS_KEY="$HOME/.certs/localhost.key" pnpm dev
```

Visit [the Manager](https://localhost:5173). A session opened in the launcher's temporary Chromium profile stays in that profile. Stop each terminal with Ctrl+C.

## Troubleshooting

- **Port already in use.** Stop the previous local server, then retry. The Manager and API require the configured origins.
- **Configuration error.** Check that the ignored Manager config has `"apiBaseUrl": "https://localhost:8787"`. Keep the API and Manager origins in `wrangler.json`. The launcher refuses conflicting settings and leaves existing files in place.
- **Chromium fails to launch.** Run `./dev --check` to test the services independently. On Linux, install missing browser libraries with `pnpm --dir orient-system-management exec playwright install-deps chromium`. For a restricted desktop, use a regular terminal or the two-terminal instructions above.
- **Forgotten password or locked account.** Follow the [local recovery instructions](orient-system-be/README.md#local-setup). Ten consecutive incorrect passwords lock the account. Running setup again preserves that lock.
- **More commands.** Run `./dev --help`. For package checks, see [backend verification](orient-system-be/README.md#verification) and [Manager verification](orient-system-management/README.md#verification).

## Verification and staging

Run the [Backend checks](orient-system-be/README.md#verification) and [Manager checks](orient-system-management/README.md#verification) independently. The real API smoke check is `./dev --check`. The [full-stack browser suite](specifications/peding-automated-integration-tests.md) is deferred. Current Playwright scenarios use intercepted responses, including the two-tab test.

After installing both packages, run `pnpm --dir orient-system-be staging dry-run --instance example --env staging` to verify the fictional staging bundles and local Static Assets responses. Follow the [staging runbook](orient-system-be/documents/staging.md) for private inventory, Access, migration, secret, deployment, smoke check and recovery procedures. CI has no deployment credentials.
