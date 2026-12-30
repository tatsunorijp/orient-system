# INF-01.1 — Staging readiness review

**Assessment: HOLD — one confirmed application blocker and one provisioning issue must be resolved before the first deployment.**

The existing staging infrastructure is substantially reusable. Authentication, category management, D1 migrations and durable idempotency are compatible with the deployment architecture.

The Manager currently cannot initialize behind the documented Cloudflare Access configuration.

**Reviewed revision:** `develop` · `c8ef177` · December 30, 2026

[Download the detailed first-deployment checklist and command reference](</private/tmp/orient-staging-review.TsQE3Kye/INF-01.1-staging-checklist.md>)

No repository files were changed. No remote Cloudflare resources were accessed, no credentials were requested, and nothing was committed, pushed or deployed.

---

## 1. Readiness assessment

| Area | Status |
|---|---|
| Backend Worker and Wrangler configuration | ✅ Ready |
| Manager staging build and Static Assets | ✅ Ready |
| D1 migrations and database integrity | ✅ Ready |
| Category management | ✅ Ready |
| Durable idempotency and scheduled cleanup | ✅ Ready |
| Authentication and application cookies | ✅ Ready locally |
| CORS and category preflight | ✅ Ready locally |
| CSP and security headers | ✅ Ready locally |
| Manager behind Cloudflare Access | ❌ Blocked |
| Cloudflare token permissions | ⚠️ Bootstrap clarification required |
| Environment isolation | ✅ Strong safeguards |
| Private configuration protection | ⚠️ Partial coverage |
| GitHub Actions | ✅ Ready |
| First-deployment runbook | ⚠️ Corrections required |

## 2. Findings by priority

### Critical

**C-01 — Cloudflare Access prevents Manager initialization**

[Runtime configuration](orient-system-management/src/shared/config/runtime.ts#L33) currently requests `/config.json` with:

```ts
mode: "same-origin",
credentials: "omit",
cache: "no-store",
redirect: "error",
```

Cloudflare Access requires its authorization cookie on protected browser requests. The documented staging configuration protects every Manager path, including `/config.json`.

I reproduced the failure using the actual staging build in Chromium with a simulated Access perimeter.

| Request | Access cookie |
|---|---|
| `/products` | Sent |
| JavaScript bundle | Sent |
| CSS bundle | Sent |
| Font | Sent |
| `/config.json` | **Missing** |

The Manager displayed its configuration error before making any API requests. An independent request using same-origin credentials returned HTTP 200.

The existing staging dry-run passes because it does not simulate Cloudflare Access.

**Proposed change for approval:** Change `credentials: "omit"` to `credentials: "same-origin"` for the configuration request. Update its unit test and architecture documentation, and add a protected-configuration browser regression test.

Keep every Manager path protected. Do not introduce an Access bypass.

[Cloudflare Access authorization cookies](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/)

### High

**H-01 — Documented token permissions may prevent initial Worker creation**

The [runbook](orient-system-be/documents/staging.md#L24) specifies Workers Scripts Edit.

Cloudflare's current permission model distinguishes Worker creation from updates. Workers Editor can deploy existing Workers and manage their secrets. Creating new Workers requires product-level Workers Admin under the current model.

This affects both API secret bootstrapping and the first Manager deployment.

**Recommendation:** Have the provisioning administrator create both isolated Workers first. Then use a staging-only deployment token with Editor access to those Workers. Confirm the account's available legacy permissions before relying on them.

[Cloudflare Workers roles and permissions](https://developers.cloudflare.com/workers/authorization/workers/)

**H-02 — Authentication CPU capacity needs verification**

The current Better Auth bundle uses scrypt. Six local Node measurements consumed approximately **47.6–48.5 ms of process CPU per password verification**.

Cloudflare Workers Free allows 10 ms of CPU per HTTP request. Local measurements cannot establish actual edge consumption, but they identify a meaningful deployment risk.

I recommend Workers Paid for staging and verification of successful and unsuccessful logins against actual edge CPU metrics. Preserve the existing password hashing configuration.

[Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)

### Medium

| ID | Finding | Recommendation |
|---|---|---|
| M-01 | The staging smoke checks omit category management. | Add `/products`, CRUD, permissions, replay, conflict and audit verification. |
| M-02 | Wrangler 4.177.0 initializes `d1_migrations` during `inspect`. | Document that first inspection can modify an empty database. Capture a pristine recovery point beforehand if required. |
| M-03 | The operator script verifies only `0001_access_invariants.sql`. | Require verification of all seven migrations before release. Consider strengthening the operator guard in a separate change. |
| M-04 | The operator's remote binding proxy inherits more environmental configuration than the deployment wrapper. | Reject conflicting Cloudflare profiles and API overrides explicitly. Continue using a clean operator shell. |
| M-05 | Git ignores documented private files but permits alternative credential filenames and SQL exports. | Extend targeted ignore rules and consider credential scanning without excluding tracked migration SQL. |

### Low

- The staging runbook describes `img-src` as self-only. The actual CSP intentionally allows `blob:` for image previews.
- The staging wrapper verifies the account internally but does not display its ID alongside the target summary, despite the runbook asking the operator to review it.
- The runbook still describes resource requirements primarily in terms of the Access module. Categories and idempotency should be included explicitly.

---

## 3. Automated verification

I executed the checks in an isolated temporary checkout of the reviewed revision, using Node 26.13.0, pnpm 10.34.10 and Wrangler 4.177.0.

| Verification | Result |
|---|---|
| Backend static checks | ✅ Passed |
| Backend coverage | ✅ 281 tests passed |
| OpenAPI generation | ✅ 10 operations |
| Backend Worker bundle | ✅ Passed |
| Manager static checks and unit tests | ✅ 340 tests passed |
| Manager production build | ✅ Passed |
| Storybook build | ✅ Passed |
| Playwright | ✅ 75 tests passed |
| Example staging validation | ✅ Passed |
| Example staging dry-run | ✅ Passed |
| Local HTTPS smoke check | ✅ Passed |
| Fresh D1 migration rehearsal | ✅ Passed |
| Additional staging-origin API smoke test | ✅ Passed |
| Simulated Access-protected Manager | ❌ Confirmed C-01 |

**696 automated tests passed.**

Backend coverage reached 97.39% statements, 93.70% branches, 99.60% functions and 98.45% lines.

The standard Chromium launch encountered the documented macOS Mach port restriction. All 75 browser tests subsequently passed using temporary single-process launch options and independent browser processes. The committed Playwright configuration remains unchanged.

### D1 verification

All seven migrations applied successfully, in order.

| Migration | Purpose |
|---|---|
| `0000_access.sql` | Authentication and staff tables |
| `0001_access_invariants.sql` | Authentication and authorization triggers |
| `0002_catalog.sql` | Catalog persistence |
| `0003_menu_order_seed.sql` | Menu ordering singleton |
| `0004_catalog_name_keys.sql` | Normalized-name safeguards |
| `0005_idempotency.sql` | Durable replay and write assertions |
| `0006_idempotency_assertions.sql` | Typed transactional conflict detection |

The local Wrangler rehearsal confirmed:

- Seven applied migrations.
- Thirteen database triggers.
- One menu-order singleton.
- Zero foreign-key violations.
- Zero pending migrations on repeated inspection and application.

I also exercised the bundled API with the staging origins and local D1. Authentication, session restoration, logout, category CRUD, keyed replay, conflicting requests, CORS and security headers passed. Each effective category mutation produced exactly one audit and one completion record.

### Git protection

The documented private manifest, `.dev.vars`, `.env.*`, `.wrangler/`, database files, private keys and Manager `public/config.json` are ignored.

No currently tracked files match the ignore rules. The targeted credential-pattern check found no suspicious matches.

However, `.envrc`, `staging-credentials.json`, alternative unmarked manifests and SQL exports can still be added accidentally. Git protection is therefore incomplete.

---

## 4. Existing functionality to reuse

No infrastructure redesign is necessary.

Retain the following implementations:

- [Staging deployment wrapper](orient-system-be/infrastructure/scripts/staging.ts)
- [Exact staging manifest validator](orient-system-be/infrastructure/scripts/staging-target.ts)
- [Account and D1 identity verification](orient-system-be/infrastructure/scripts/target.ts)
- [Sanitized Manager packager](orient-system-be/infrastructure/scripts/staging-assets.ts)
- [Backend staging template](orient-system-be/infrastructure/cloudflare/staging.example.json)
- [Manager staging template](orient-system-management/infrastructure/cloudflare/staging.example.json)
- [Manager security headers](orient-system-management/infrastructure/cloudflare/_headers)
- [Credential-free staging workflow](.github/workflows/staging.yml)

The existing implementation already provides explicit target selection, production rejection, interactive UUID confirmation, strict deployment, secret-name verification, installation isolation and temporary build cleanup.

Categories reuse the existing D1 binding. **No additional Worker, R2 bucket, KV namespace, Queue or Durable Object is required.**

The hourly cron already handles authentication and idempotency cleanup.

---

## 5. Manual Cloudflare configuration checklist

Use `<instance>` for the approved installation slug and `<zone>` for its dedicated staging DNS zone.

### Resources

| Resource | Required configuration |
|---|---|
| Cloudflare account | Isolated staging resources, preferably a dedicated account |
| DNS zone | Active, controlled by the selected account |
| API Worker | `orient-<instance>-staging-api` |
| Manager Worker | `orient-<instance>-staging-manager` |
| D1 database | `orient-<instance>-staging-db` |
| API Custom Domain | `api-staging.<zone>` |
| Manager Custom Domain | `manager-staging.<zone>` |
| Access applications | Two self-hosted applications covering all paths |
| Authentication secret | Unique `BETTER_AUTH_SECRET`, preferably 48 random bytes encoded as base64url |
| CPU capacity | Workers Paid recommended |

### Security settings

- [ ] Enforce HTTPS on both hostnames.
- [ ] Confirm both origins are same-site.
- [ ] Remove conflicting DNS records and routes.
- [ ] Let Custom Domains manage DNS and certificates.
- [ ] Protect both applications before serving traffic.
- [ ] Allow only the approved staging group and identity provider.
- [ ] Deny unauthorized users.
- [ ] Enable **Bypass OPTIONS requests to origin** on the API Access application only.
- [ ] Keep actual API requests protected.
- [ ] Disable `workers.dev`, preview URLs and alternate public endpoints.
- [ ] Keep API and configuration responses outside cache overrides.
- [ ] Disable incompatible edge script injection.
- [ ] Enable API observability with invocation logs disabled.
- [ ] Confirm D1 Time Travel availability and retention.
- [ ] Disable automatic deployments and source integrations.

[Cloudflare Access CORS configuration](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/cors/) · [Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

### Deployment token

Recommended permissions after provisioning both Workers:

| Scope | Permission |
|---|---|
| Selected API and Manager Workers | Workers Editor |
| Staging D1 | D1 Write/Edit |
| Selected zone | Zone Read |
| Selected zone | Workers Routes Write/Edit |

D1 Write is accepted for database identity, queries and bookmarks. Keep provisioning administration and reviewer permissions separate.

Do not grant production access or put the deployment token into the Worker runtime, Manager bundle or GitHub Actions.

### Settings already managed by the templates

The deployment process configures these automatically:

- Sole D1 binding `DB`.
- `INSTANCE` and `ENVIRONMENT=staging`.
- `API_ORIGIN` and `MANAGER_ORIGIN`.
- `nodejs_compat`.
- Hourly cron `17 * * * *` UTC.
- Manager runtime configuration, SPA fallback, CSP and caching policies.

---

## 6. Exact first-deployment commands

**Execute these only after resolving C-01 and confirming provisioning permissions.** The following sequence preserves the existing manual deployment process.

### Step 1 — Install and validate locally

From the repository root:

```sh
node --version
pnpm --version
git status --short --branch

pnpm --dir orient-system-management install --frozen-lockfile

cd orient-system-be
pnpm install --frozen-lockfile

pnpm staging validate --instance example --env staging
pnpm staging dry-run --instance example --env staging
```

**Expected:** Both fictional bundles pass validation, including Static Assets, runtime configuration, MIME types, headers and caching.

Remain in `orient-system-be`.

### Step 2 — Prepare the private manifest

Load the following environment variables privately from the approved inventory and secret manager.

| Variable | Source |
|---|---|
| `ORIENT_STAGING_ACCOUNT_ID` | Independent staging inventory |
| `ORIENT_STAGING_DATABASE_ID` | Staging D1 UUID |
| `ORIENT_STAGING_ZONE` | Dedicated zone name |
| `CLOUDFLARE_ACCOUNT_ID` | Independently verified active account |
| `ORIENT_STAGING_API_TOKEN` | Secret manager, needed for remote operations |

Use a clean interactive zsh terminal.

```sh
set +x
umask 077

read -r 'instance?Approved installation slug: '

config="infrastructure/cloudflare/$instance.staging.private.json"

git check-ignore -v -- "$config"
git ls-files -- "$config"
```

Confirm the first Git command reports an ignore rule and the second prints nothing.

For a new installation:

```sh
cp -n infrastructure/cloudflare/staging.example.json "$config"
vi "$config"
```

Replace `<instance>`, `<account-id>`, `<database-id>` and `<zone>` throughout the private file. Preserve all other fields.

Never place credentials or signing secrets in this manifest.

### Step 3 — Validate the real target locally

```sh
pnpm staging validate --instance "$instance" --env staging

pnpm staging dry-run --instance "$instance" --env staging
```

**Expected:** Exact manifest validation, correct staging origins and successful local builds.

### Step 4 — Inspect and migrate D1

The following commands begin remote operations. Each requires independent terminal confirmation.

```sh
pnpm staging inspect --instance "$instance" --env staging
```

Expect all seven pending migrations on a fresh database. Record the Time Travel bookmark.

```sh
pnpm staging migrate --instance "$instance" --env staging
```

Review and confirm the migration prompt.

```sh
pnpm staging inspect --instance "$instance" --env staging
```

**Expected:** Zero pending migrations and an updated bookmark.

### Step 5 — Configure the signing secret

```sh
pnpm staging secret --instance "$instance" --env staging
```

Enter the independently generated signing secret at Wrangler's hidden prompt.

**Expected:** Successful creation of `BETTER_AUTH_SECRET`. Recheck public endpoint settings.

### Step 6 — Deploy the Backend

```sh
pnpm staging deploy-api --instance "$instance" --env staging
```

**Expected:** Successful strict deployment, correct D1 binding, API domain, cron and Worker version.

Authenticate through Access on the API hostname first. Verify `/api/v1/admin/session` returns `401 UNAUTHENTICATED` without an application session.

### Step 7 — Create the first owner

```sh
pnpm user:create --instance "$instance" --env staging
```

Explicitly select `owner`. The default selection is `user`.

Use fictional account data and a unique password. Expect a verified profile and audit reference.

### Step 8 — Deploy the Manager

```sh
pnpm staging deploy-manager --instance "$instance" --env staging
```

**Expected:** A fresh sanitized build, successful local verification and publication on the Manager staging domain.

Remove the deployment token from the shell when finished.

```sh
unset ORIENT_STAGING_API_TOKEN
```

### Step 9 — Acceptance checks

Before opening staging to testers, verify:

- Access protection and authenticated `/config.json` delivery.
- Sign-in, session restoration, cookie attributes and cross-tab logout.
- Direct navigation to `/account` and `/products`.
- Category search, pagination, creation, editing and deletion.
- Read-only staff restrictions.
- Identical-key replay without duplicate writes.
- Changed-payload and stale-version conflicts.
- Both scheduled cleanup operations.
- Actual CPU usage, logs, security headers and recovery readiness.

The [detailed checklist](</private/tmp/orient-staging-review.TsQE3Kye/INF-01.1-staging-checklist.md>) includes exact preflight commands, database verification SQL, expected responses and recovery instructions. It is stored outside the repository in a temporary local directory.

---

## 7. Proposed changes pending your review

I recommend the following order for INF-01.2.

| Priority | Proposed change |
|---|---|
| 1 | Correct Manager runtime configuration credentials for Cloudflare Access. |
| 2 | Add a browser regression test covering Access-protected configuration. |
| 3 | Update the staging runbook for Worker provisioning, permissions and CPU capacity. |
| 4 | Add category and idempotency deployment smoke checks. |
| 5 | Strengthen operator environment validation and private-file safeguards. |

**No proposed changes have been implemented.** The existing architecture, manual deployment model and security safeguards should be preserved.
