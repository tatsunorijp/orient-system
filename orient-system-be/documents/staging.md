# Isolated Cloudflare staging

The [staging command](../infrastructure/scripts/staging.ts) prepares one installation at a time. Local validation requires both packages installed, Node 26.13.0 and pnpm 10.34.10. Run from the repository root, then stay in the Backend directory for the remaining commands.

```sh
pnpm --dir orient-system-management install --frozen-lockfile
cd orient-system-be
pnpm install --frozen-lockfile
pnpm staging validate --instance example --env staging
pnpm staging dry-run --instance example --env staging
```

The reserved example uses an invalid DNS suffix, a zero account and a fictional D1 UUID. The [read-only workflow](../../.github/workflows/staging.yml) runs the same dry run without deployment credentials. It bundles the API, builds the Manager in a temporary directory, exercises Static Assets through local Wrangler and dry-runs its upload. It never binds remote D1 to the test server. Temporary output is removed on exit. After an interrupted process, inspect any leftover `.wrangler/staging-*` directories privately before removing them.

| Environment | Target and safeguards                                                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Local       | [wrangler.json](../wrangler.json) uses localhost, a dummy account and emulated demo D1. Use the local launcher. Never deploy this file.                                                    |
| Staging     | Exact private manifest and separate inventory, staging-specific token, verified remote D1, explicit terminal confirmation per operation. CI and the example cannot perform remote actions. |
| Production  | Separate account credentials, bindings, secrets and domains. The staging command rejects production. Production release automation is outside this increment.                              |

## Prepare the installation manually

1. Obtain authorization and a private resource inventory. Choose an installation slug of at most 40 lowercase letters, numbers or hyphens, starting with a letter or number. Reserve `demo` and `example`. Use a dedicated active DNS zone for this installation with available `manager-staging.<zone>` and `api-staging.<zone>` names. Confirm that the HTTPS origins are same-site, DNS records do not conflict, both belong to the selected account and neither serves production. [Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) manage DNS and certificates. Require HTTPS at the edge. Keep workers.dev and preview URLs disabled.
2. Separate provisioning and deployment permissions. An administrator needs control of the chosen zone, certificates, DNS, HTTPS enforcement and Zero Trust Access applications and policies. Scope the staging token to the selected account and zone only. Grant D1 read for identity checks and edit for migrations and operator writes, Workers Scripts edit for versions, secrets, assets and schedules, Zone read and Workers Routes edit for domains. Grant log and analytics read to reviewers separately. Restrict token lifetime. Prefer a dedicated staging account when account-wide grants could reach production. Never reuse production credentials or provide Cloudflare administration credentials to a Worker or browser.
3. Before exposing either hostname, configure two self-hosted Cloudflare Access applications covering all paths. Allow only the staging group with the approved identity provider. Deny other users. On the API application enable **Bypass OPTIONS requests to origin** under advanced CORS settings. Browsers omit credentials on preflight. The Worker still checks the exact origin. Do not bypass actual requests or inject service tokens into the SPA. Follow [Access CORS guidance](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/cors/). Sign into Access on the API hostname in a top-level tab first, then on the Manager. Repeat after Access expiry if a fetch encounters an Access redirect. Application login and server authorization remain mandatory.
4. In the selected account's D1 dashboard create a new empty database named `orient-<instance>-staging-db`. Record its UUID independently. Check it against the inventory of all installations and production. Reserve Worker names `orient-<instance>-staging-api` and `orient-<instance>-staging-manager`. Stop if a name, domain or UUID is already assigned elsewhere. No bucket is needed by the current access module.
5. In a clean private operator shell, load `ORIENT_STAGING_ACCOUNT_ID`, `ORIENT_STAGING_DATABASE_ID` and `ORIENT_STAGING_ZONE` from the approved inventory. Set `CLOUDFLARE_ACCOUNT_ID` from the active account and inject `ORIENT_STAGING_API_TOKEN` from a secret manager. Remove unrelated Cloudflare credentials, profiles and API overrides. Keep shell tracing off. Use the zone name alone in lowercase. Copy the template once, substituting your approved slug for the example shell value below.

```sh
instance=your-installation
config="infrastructure/cloudflare/$instance.staging.private.json"
cp -n infrastructure/cloudflare/staging.example.json "$config"
```

Replace all occurrences of `<instance>`, `<account-id>`, `<database-id>` and `<zone>` inside the ignored file. Keep the sole remote binding `DB`, migration path, cron, origins and domain routes intact. Never put tokens, the signing secret or account seeds in it. The [validator](../infrastructure/scripts/staging-target.ts) reconstructs the expected manifest from the independent inventory, rejects additional fields and checks the operator target. The Manager manifest and CSP are generated from the same selection. Never copy production files as a starting point.

## Release order

Each remote command below requires its own explicit invocation from a terminal. Review the displayed installation, origins, account and database against the private record. The remote guard verifies the D1 name and UUID through Cloudflare before requesting the database UUID for confirmation. Stop on any mismatch. Raw Wrangler commands bypass the wrapper.

```sh
pnpm staging validate --instance "$instance" --env staging
pnpm staging dry-run --instance "$instance" --env staging
pnpm staging inspect --instance "$instance" --env staging
```

1. Review pending SQL against the expected migration history. Record the D1 Time Travel bookmark and previous Worker versions in the private release record. For an existing database take an encrypted export and verify the restore procedure below before changing it. Pause writes for an incompatible migration.
2. Run `pnpm staging migrate --instance "$instance" --env staging`. Review the new bookmark and Wrangler's migration prompt. Re-run `inspect` and verify no pending migrations. Never edit applied SQL, remove triggers, bypass guarded writes or apply a migration through a second tool.
3. Generate an independent high-entropy signing secret for this installation and environment in a password manager, for example 48 random bytes encoded as base64url. Run `pnpm staging secret --instance "$instance" --env staging` and enter it at Wrangler's hidden prompt. When bootstrapping a missing Worker, confirm only creation of the expected API Worker behind the perimeter. Check that no public development URL is enabled. [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) stay out of config, command arguments and logs. Rotation uses this same operation and can activate a new version immediately. Schedule it, expect reauthentication, test a fresh session and retire the old value. Do not restore a compromised secret during rollback.
4. Run `pnpm staging deploy-api --instance "$instance" --env staging`. The wrapper checks the required secret name, then uses Wrangler strict deployment. Verify identity, schedule, domain, Access and signed-out health before continuing. Investigate conflicts instead of forcing an overwrite.
5. For a new database run `pnpm user:create --instance "$instance" --env staging` once. Use a fictional owner and private unique password. Confirm the target ID. Use the same inventory and staging token for operator recovery. No public provisioning route exists.
6. Run `pnpm staging deploy-manager --instance "$instance" --env staging`. This rebuilds and verifies assets locally immediately before publishing. Record both version IDs and the migration level. Perform all smoke checks before opening staging to testers.

## Response policies and smoke checks

The Manager uses [Workers Static Assets SPA fallback](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/) and [header rules](https://developers.cloudflare.com/workers/static-assets/headers/). The staging build disables Vite public-directory copying and env-file loading. Only the built index, fingerprinted JS, CSS and bundled Inter WOFF2 files are accepted. The packager adds the public API origin in `config.json` and the [_headers policy](../../orient-system-management/infrastructure/cloudflare/_headers). HTML uses default revalidation, runtime configuration is JSON with no-store, and fingerprinted assets are immutable for one year. Never upload the development build directory or Storybook.

CSP starts from deny-all. Scripts, styles, fonts, images and forms are restricted to self. Connections allow only self and the selected API. The API serves data with a deny-all CSP. Both hosts deny framing and base URL injection, disable MIME sniffing, suppress referrers and disable camera, microphone and geolocation. HSTS covers each HTTPS staging host for one day. There is no preload or subdomain inheritance. Local API responses omit HSTS. Do not broaden this scope without domain review.

- From an unauthorized browser confirm both hosts block access and there are no alternate public Worker endpoints. Check valid TLS, HTTPS enforcement and effective headers at the edge. Exclude API and configuration paths from cache overrides. Disable any edge script injection incompatible with CSP.
- Without cookies, check the API preflight from a terminal. Expect 204 with the exact Manager origin, credentials enabled, Content-Type and all five methods. Repeat with `https://untrusted.invalid` as Origin and expect 403 with no allow-origin header.

```sh
curl --silent --show-error --dump-header - --output /dev/null \
  --request OPTIONS "https://api-staging.$ORIENT_STAGING_ZONE/api/auth/sign-in/email" \
  --header "Origin: https://manager-staging.$ORIENT_STAGING_ZONE" \
  --header "Access-Control-Request-Method: POST" \
  --header "Access-Control-Request-Headers: content-type"
```

- After Access authentication, visit the Manager without an application cookie. A credentialed GET to `/api/v1/admin/session` must return 401 `UNAUTHENTICATED`, no-store and a request ID. This checks routing and policy without exposing infrastructure. A signed-in GET and profile verification also exercise D1. Do not add a public diagnostics route.
- Check direct navigation and refresh at `/account`, MIME types, CSP console, fonts and both themes. Verify one login POST, no extra handoff GET, host-only Secure HttpOnly SameSite=Lax cookies, successful restoration and an unchanged deadline. Open a second tab and confirm logout hides both profiles. Verify a separate browser profile remains independent. Check blocked origins, denied actions, operator reset and scheduled cleanup with fictional accounts. Never save cookie values, form bodies or unsanitized browser traces.
- In Workers Logs filter by instance, request ID, action, method, status, durationMs and failure. Check latency percentiles, CPU, 5xx rates, sign-in 401s, 429s, `account.locked`, `session_compensation` and failed `access.cleanup` or `idempotency.cleanup` events. Compare both cleanup actions with the hourly cron and check for [sustained replay backlog](005-idempotency.md#retention-and-maintenance). Investigate via [bounded diagnostics](003-session-delivery.md#failure-handling). Keep invocation logs disabled to avoid recording request details. Record only redacted results and the release decision.

## Backup, rollback and recovery

Stop rollout for wrong bindings, exposure, mismatched migrations, broken authentication, policy regressions, failed cleanup, repeated errors or unacceptable latency relative to the previous release. Restrict Access, pause writes and retain sanitized evidence. Do not replay unconfirmed requests.

- **Application rollback.** In the selected account open each affected Worker's deployments, verify its exact staging name and domain, and roll back to the recorded compatible version. Check bindings, secrets, routes, cron, Manager configuration and headers separately. This leaves D1 unchanged. For a first release with no safe predecessor, keep access blocked and fix forward.
- **Database backup.** After target verification use the selected D1 dashboard's export feature. Store the export as sensitive data in separate encrypted, access-controlled backup storage outside Git. Record the timestamp, migration level, database UUID and [Time Travel bookmark](https://developers.cloudflare.com/d1/reference/time-travel/). Check the actual retention window. Rehearse import into a new isolated recovery database and check migration history, constraints, triggers, audit integrity and access invariants without exposing records.
- **Database recovery.** Prefer a tested forward migration. If restoration is necessary, obtain approval for data loss after the chosen time. Reconfirm account, database name and UUID with `inspect`, stop writers and scheduled changes, capture another bookmark and restore the selected staging D1 to the recorded point using Time Travel. Verify migrations, last active owner, locks, revocations and audit history. Recovery can resurrect old credentials or sessions. Reconcile security changes, rotate signing material as needed and repeat smoke checks with compatible Workers before reopening access.
