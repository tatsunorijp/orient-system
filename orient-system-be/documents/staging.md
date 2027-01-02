# Isolated Cloudflare staging

Use the [staging command](../infrastructure/scripts/staging.ts) for one installation at a time. Operators initiate releases manually through GitHub. PR validation has no deployment credentials. The wrapper refuses production, CI remote operations and non-interactive remote use.

## Publish a GitHub Release to staging

Use [Deploy staging](../../.github/workflows/deploy-staging.yml) for a reviewed pair of existing Workers. The operator CLI still rejects remote CI use. PR validation has no deployment credentials. This separate job never creates accounts, runs Playwright, applies migrations, sets secrets, provisions resources or changes routes. It stages both uploads, then activates and checks the API before activating the Manager. The two activations are **not atomic**.

### One-time setup and infrastructure changes

1. Follow the isolation gate and verify the existing hosts, Access policy, alternate URLs, Worker IDs, secret name and schedule. Reuse the current D1 and accounts. Check the migration ledger and backup before applying only pending migrations with the operator procedure. For the media upgrade verify the private R2 bucket and migrations through 0008, and update the ignored manifest with MEDIA and CURRENCY. Verify the bucket creation timestamp directly in Cloudflare. Keep privileged provisioning separate from release automation. A temporary operator token can be revoked immediately after that work.
2. In GitHub Settings → Rules → Rulesets, restrict creation, updates and deletions of v* tags to trusted releasers. Review workflow and script changes before merging. Under Settings → Environments create staging. Select only **tags** matching v*, with no branches. Only trusted operators may create those tags. The workflow itself runs from the tag, so an in-file check alone cannot protect a secret. If the tag issuer is not trusted, require independent environment review. Keep deployment secrets out of repository-wide secrets.
3. In Cloudflare create **one account API token** with Specified Workers → Editor for exactly the two existing staging Worker IDs. Set a rotation date. Save it directly in the staging environment secret ORIENT_STAGING_API_TOKEN. Prefer an expiry within the authorization period. Keep it for subsequent releases, or replace it before the next release if revoked. No application passwords, signing key, service token, DNS, Access admin, D1 or R2 management grants belong in this job. The token can change code with access to Worker bindings. Protect it accordingly.
4. From the reviewed checkout, load the seven private inventory fields described under Private target and the two Worker IDs (ORIENT_STAGING_API_ID and ORIENT_STAGING_MANAGER_ID). Set ORIENT_STAGING_REVIEW_UNTIL to the approved UTC expiry in ISO format, no later than the applicable isolation review deadline. For the current shared-zone exception this is 2027-01-29T00:00:00Z. Generate the private snapshot locally without any API token.

```sh
cd orient-system-be
node infrastructure/scripts/deploy-staging.ts --prepare --instance "$instance" --env staging
gh secret set ORIENT_STAGING_TARGET --env staging < release.private.json
```

Inspect the ignored file privately before the second command. It contains deployment settings, no credential. The generator refuses to overwrite an existing file. Safely remove the local copy after installation. Review and regenerate on expiry or when migrations, templates, headers or inventory change. The fingerprint detects changed release inputs. It cannot confirm live SQL history, R2 creation date or continued isolation. Invalidate the snapshot before resource replacement or manual infrastructure changes and recheck the live inventory before regenerating. The initial media upgrade may add a missing MEDIA binding. A mismatched existing binding blocks deployment.

### Each release

Merge the reviewed changes through develop into main. In Releases → Draft a new release, create a new tag such as `v0.1.0-rc.1` on **main**, mark it as a pre-release and choose Publish release. Stable `vX.Y.Z` releases also target staging only. No deployment occurs on merge, tag push, draft save or release edit. Use a new tag for a new revision. The release commit must match the current main head at job validation. The checkout uses the event SHA. The default branch and the tagged revision must include this workflow.

In Actions, check the commit and both confirmation messages. Save the previous and new Worker versions privately. A green job confirms the deployment metadata and the expected unauthenticated Access redirects. It does not prove application health. Record manual results against the tag. If anything fails, check both active versions before retrying. For partial activation use the compatible rollback procedure below. Never reset D1 or recreate accounts as part of a retry.

| When | Steps on staging | Expected outcome |
| --- | --- | --- |
| Every release | In a private window open the API session URL before signing in. Complete Access, then open the Manager and sign in with an existing account if needed. | Access challenges the anonymous browser. The API returns 401 UNAUTHENTICATED without an app session. The Manager opens without a redirect loop. |
| Every release | Open Productos, reload the page and inspect a known entry. Exercise the change listed in the release notes. | The session survives reload. Data and the released behavior match the expected state. |
| First media release or storage change | Use a disposable product, attach a small static JPEG, save, reopen, remove the image, save and refresh. | The preview survives reload, then disappears. The bucket stays private. This does not verify scheduled removal. |
| Menu or stock change | On a disposable item toggle availability, save, reopen and restore it. If testing stock, enable tracking and set quantity to zero. | Availability persists. The unavailable or depleted item is excluded from the customer projection behind Access. Restore test data. |
| Authentication or edge change | Use a test account with no previous failures. Try one incorrect password, then the correct one, reload and sign out. Check a protected page again. | A generic failure precedes a successful session. After logout the page requires authentication. Never test lockout on the owner. |
| Authorization change | Sign in as an existing user, then an admin, and inspect product editing. | Only authorized roles can save. UI checks alone do not establish API enforcement. |

Retain the detailed qualification and recovery checks below for first use, affected infrastructure or feature changes, incident investigation and production readiness. Do not repeat the entire checklist for an unrelated staging release.

## Local preparation

Use a clean, reviewed checkout, Node 26.13.0 and pnpm 10.34.10. Start at the repository root, then stay in the Backend directory. Run the [Backend](testing.md) and [Manager](../../orient-system-management/documents/testing.md) checks for the revision intended for release.

```sh
pnpm --dir orient-system-management install --frozen-lockfile
cd orient-system-be
pnpm install --frozen-lockfile
pnpm staging validate --instance example --env staging
pnpm staging dry-run --instance example --env staging
```

The example uses an invalid DNS suffix, a zero account, a fictional D1 UUID and fictional private bucket pins. The [read-only workflow](../../.github/workflows/staging.yml) runs the dry run. It bundles the API, builds the Manager in a temporary directory, checks Static Assets through local Wrangler and dry-runs both uploads. No remote D1 or R2 is bound to the test server. Inspect leftover `.wrangler/staging-*` directories privately after interruptions. The [browser regression](../../orient-system-management/e2e/manager.spec.ts) simulates Access. Only the live checks below establish edge behavior.

## Isolation gate

Keep local emulation, staging and production separate. Use [wrangler.json](../wrangler.json) only for the fictional local demo. Each installation and environment needs its own Worker pair, hostnames, D1, private R2 bucket, bindings, secrets, configuration, operational credentials and data. Never use production data or share runtime resources across restaurants. [Architecture §5](../../specifications/all/Architecture.md#5-cloudflare-and-environments) calls for a dedicated zone and identifies the risks of centralized accounts. Prefer a dedicated staging account, especially if grants can reach public workloads.

**Verify these safeguards before initial provisioning and whenever the scope changes.** The [MVP exception](../../specifications/all/Architecture.md#51-temporary-mvp-exception-inf-013) permits the first staging installation to share the administrative account and public site zone under the safeguards below. The wrapper verifies target identifiers but cannot prove isolation, effective token scope or Access policy. Verify each reported resource independently.

Obtain a dedicated zone and isolate account-wide privileges, or obtain an explicit, time-limited exception from the architecture and site owners before any further remote action on the shared target. Record the affected resources, approved operations, owner, residual risk, expiry, rollback and exit plan privately. An exception cannot authorize sharing application resources, production data or secrets. Stop if any safeguard below cannot be demonstrated.

- **Administrative access.** Product-level Workers Admin can change unrelated Workers. Zone-level route rights can redirect public traffic. D1 permissions may cover other databases in the account. Inventory actual grants, require independent review for provisioning and route changes, revoke broad access promptly and isolate the account if access cannot be constrained as approved.
- **Public traffic.** Compare existing DNS, wildcard routes, Custom Domains, certificates, Access policies, redirects, cache, WAF and response rules against a private baseline. Limit changes to the two exact staging hosts. Never replace a record, change the apex, `www`, the public Worker or a zone-wide setting. Stop on any conflict or unexpected diff. Verify the public site's configuration remains unchanged after each step.
- **Same-site exposure.** Sibling hosts share a browser site. Parent-domain cookies could reach staging and same-site requests may carry cookies. Verify cookie scopes and collisions, retain host-only application cookies, exact Manager Origin and CSRF checks, and protect every path. Reject unsafe inherited rules or cookies. Use an isolated domain if necessary.
- **Shared limits.** Review quotas, plan costs, traffic limits and alerting with the site owner. Monitor both workloads and halt staging on public impact. Keep staging rollback independent of public DNS and services.

Use read-only metadata for provisioning checks. Record owner, date, resource IDs, current public Worker versions, active rules and policy coverage privately. Capture TLS, status, redirects, cookie scopes and response fingerprints for the apex and `www` without credentials. A denied read or an incomplete list requires separate reviewer evidence. Do not infer absence. Avoid `staging inspect` during provisioning because it can create a migration ledger.

On drift, halt provisioning, notify both owners and revoke the temporary credential. For an authorized rollback, detach only the newly created staging Custom Domains after rechecking their IDs and ownership. Keep Access in place. Preserve D1 and pre-existing resources, then verify the public baseline again.

## Provisioning and permissions

1. Obtain an approved inventory and installation slug of 1–40 lowercase letters, digits or hyphens, starting with a letter or digit. Reserve `demo` and `example`. Verify the account ID, active zone, exact same-site HTTPS origins `https://api-staging.<zone>` and `https://manager-staging.<zone>`, and availability of both names. Let [Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) manage DNS and certificates. Enforce HTTPS for these hosts.
2. Verify or provision two self-hosted Access applications before exposing either Worker. Allow only the approved staging group and identity provider. Deny everyone else. Protect **every Manager path**, including `/config.json`, navigations, fonts and bundles. On the API application only, enable [Bypass OPTIONS requests to origin](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/cors/). The Backend alone handles CORS. Keep all actual API requests protected. Never add exemptions, edge-generated CORS headers or client service tokens.
3. Verify or provision `orient-<instance>-staging-db`. Independently compare its UUID and name with the inventory of every installation and production. Stop on reuse or unexpected data. Access, Catalog, audits and [durable idempotency](005-idempotency.md) use the sole `DB` binding. After separate approval verify or provision a dedicated private `orient-<instance>-staging-media` bucket under the approved account in the default jurisdiction. Independently compare its creation timestamp, name, account and jurisdiction with the inventory across environments. Verify no other Worker or client has object access. Disable r2.dev, public domains and lifecycle rules that could remove live images. Reject shared, production, recreated or unverified storage. Keep Access on the entire API, including the public menu and published media. Do not enable alternate hosts.
4. Reserve `orient-<instance>-staging-api` and `orient-<instance>-staging-manager`. Check existing ownership, version IDs, bindings and routes. Use the permissions below to provision missing Workers without public endpoints. Keep `workers.dev`, preview URLs and source-triggered deployments disabled. Check again after each version change.
5. After independent baseline review and interactive target confirmation, use [Create Worker](https://developers.cloudflare.com/api/workers/methods/create/) with each exact name and both `subdomain.enabled` and `subdomain.previews_enabled` set to `false` in the initial request. Read back both flags, IDs, version state and absence of bindings or triggers. Never upload a starter application. With Access verified, attach only the matching [Custom Domain](https://developers.cloudflare.com/api/workers/domains/methods/update/) in the verified zone with previews disabled. Refuse any conflicting record or replacement. If a version is required, defer the connection until an authorized deployment. Recheck the public baseline after each change and test unauthorized denial on both staging origins, including static paths and API requests.

Follow [Cloudflare Workers roles and permissions](https://developers.cloudflare.com/workers/authorization/workers/). Confirm the scopes actually available in the selected account. Legacy Workers Scripts Edit is insufficient evidence of creation rights.

| Phase                     | Required access and limits                                                                                                                                                                                                                                                                                                                                      |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Initial provisioning      | A trusted provisioner uses temporary **Workers Admin at Workers product scope** to create both missing Workers. Per-Worker roles require an existing Worker. This also matters if `secret put` or the first Manager deployment would create one. Prefer pre-creation, verify both names and revoke Admin immediately. The reported 30-day expiry is a backstop. |
| Subsequent deployments    | Use **Workers Editor scoped only to the two existing Workers** for versions, assets, schedules and existing Worker secrets. Stop on a creation prompt. Never keep Admin as the fallback for failed deployments.                                                                                                       |
| D1 operations             | Grant D1 read/write for identity, bookmarks, migrations, queries and operator writes at the narrowest available scope. Verify permissions for Wrangler's remote binding proxy before operator use. Keep database administration separate where possible.                                                                                                        |
| R2 identity               | Verify the [bucket metadata endpoint](https://developers.cloudflare.com/api/r2/buckets/methods/get/) with the narrowest approved scope. The wrapper only reads metadata. If the account requires broader write or account-wide privileges, stop for review and isolation. Never issue object credentials to the Worker or Manager. Use the private binding.     |
| Custom Domains            | Scope Zone Read and Workers Routes Write to the selected zone for connection changes, alongside Worker Editor. Remove route write when no connection changes are needed. Review any unexpected route reconciliation before granting access.                                                                                                                     |
| Administration and review | Keep DNS, certificate, HTTPS and Access administration separate. Give reviewers only the necessary log and analytics read access. Keep administrative tokens out of the Worker runtime, Manager, Git and CI.                                                                                                                                                    |

**Authentication capacity.** [Workers Free allows 10 ms of CPU per HTTP request](https://developers.cloudflare.com/workers/platform/limits/#cpu-time). Local password verification used roughly 48 ms of Node process CPU in the readiness review. Edge consumption remains unverified. We recommend Workers Paid for staging. Verify the effective limit on the serving version and deploy a new version after a plan upgrade. Preserve Better Auth's existing scrypt configuration. Require the [edge login checks](#authentication-and-edge-cpu) before opening access.

### Operator credentials and release credentials

Use the [release procedure](#publish-a-github-release-to-staging) for routine version changes. The interactive operator commands above also call D1 and R2 metadata endpoints and can reconcile Custom Domains. They require separate review of the applicable grants. Never expand the GitHub token to make an operator command work.

### Revoke the temporary provisioning token

As soon as provisioning ends or is abandoned, identify the bootstrap token by owner, token ID, name and expiry. Compare with the private record and exclude the public website build token. An authorized administrator deletes only that token in [Account API tokens](https://developers.cloudflare.com/api/accounts/tokens/methods/delete/) or, for a user-owned token, the owner's [User API tokens](https://developers.cloudflare.com/api/user/tokens/methods/delete/). Do not roll it or wait for automatic expiration. Confirm removal in the issuer's list and audit log. If the old credential is still in the private session, verify it no longer authenticates against the correct issuer. A network error alone proves nothing. Clear the process environment, close the session, remove the stored temporary value and record UTC time and reviewer. Recheck the public baseline and staging endpoint settings. Investigate unexpected use immediately.

## First-deployment checklist

Stop after any failure, unexpected creation or overwrite prompt, or disagreement with the approved inventory. Record only sanitized results in the private release record.

- [ ] Complete local preparation and clear the isolation gate. Confirm the plan, both Access policies, reserved resources, scoped grants and bootstrap revocation.
- [ ] Prepare the private manifest and run the two local checks below.
- [ ] Confirm the recovery point, inspect D1, migrate and verify the complete applied history.
- [ ] Set the signing secret, deploy the API and confirm Access and signed-out health.
- [ ] Create the first owner and test accounts, deploy the Manager and remove deployment credentials.
- [ ] Pass all edge, authentication, category, product, media, audit and cleanup checks. Record Worker versions, migration level, rollback readiness and release approval before allowing testers.

### Private target

Use a clean private terminal. Load `ORIENT_STAGING_ACCOUNT_ID`, `ORIENT_STAGING_DATABASE_ID` and lowercase `ORIENT_STAGING_ZONE` from the approved inventory. Pin `ORIENT_STAGING_CURRENCY` independently to the installation’s approved `PYG` or `USD` code. The credential-free example uses PYG. Also pin `ORIENT_STAGING_MEDIA_BUCKET`, `ORIENT_STAGING_MEDIA_JURISDICTION` (`default`) and `ORIENT_STAGING_MEDIA_CREATED` (the exact ISO creation timestamp returned by Cloudflare). Set `CLOUDFLARE_ACCOUNT_ID` independently from the active account. Use a bare zone name. Keep credentials out of local checks. Substitute the approved slug below.

```sh
set +x
umask 077
instance=your-installation
config="infrastructure/cloudflare/$instance.staging.private.json"
git check-ignore -v -- "$config"
git ls-files -- "$config"
```

Proceed only if Git reports an ignore rule and no tracked file. Copy the template once with `cp -n infrastructure/cloudflare/staging.example.json "$config"`. Replace `<instance>`, `<account-id>`, `<database-id>`, `<currency>` and `<zone>` throughout the ignored file. Existing private inventories and manifests need operator review and the matching nonsecret `vars.CURRENCY` before validation. Changing the code never converts stored prices. Verify the intended minor units and Manager compatibility first. For an existing manifest add exactly the template’s single `MEDIA` binding, with the approved bucket name and jurisdiction. Leave local emulation and preview overrides out of the staging manifest. Never copy production files or add tokens, account seeds or signing material. Store exports and credentials outside the repository. Ignore rules cannot protect tracked or force-added files.

```sh
pnpm staging validate --instance "$instance" --env staging
pnpm staging dry-run --instance "$instance" --env staging
```

The [validator](../infrastructure/scripts/staging-target.ts) reconstructs the exact manifest from the inventory, rejects extra fields and generates the Manager manifest and CSP from that selection. Local output identifies the **inventory** account. No remote identity check has occurred.

### D1 inspection and migration

**Remote operations start here.** Inject `ORIENT_STAGING_API_TOKEN` privately from a secret manager. Use a clean shell without saved profile overrides, unrelated credentials, dotenv files or proxies. Remote staging commands reject `CF_*`, `CLOUDFLARE_*` and `WRANGLER_*` variables except `CLOUDFLARE_ACCOUNT_ID` and `WRANGLER_SEND_METRICS`. This includes generic API tokens, global keys, email, auth profiles, API URLs, headers and environment overrides. The staging token is passed to Wrangler only in the isolated environment for remote operations.

Each command requires an interactive terminal and independent confirmation of the database UUID and private bucket name. Compare the displayed **verified** account ID, instance, database and applicable origins with the private record. The guard checks the account against the manifest and verifies the D1 name and UUID and R2 name, creation timestamp and jurisdiction through Cloudflare before confirmation. Redirects and missing metadata fail closed. These checks cannot establish exclusive ownership or private policy. Verify both independently. Raw Wrangler commands bypass these checks.

**Treat first inspection as write-capable.** Wrangler 4.177.0 creates `d1_migrations` if absent when listing migrations, even on an empty database. The wrapper obtains [Time Travel information](https://developers.cloudflare.com/d1/reference/time-travel/) **before** listing. If a pristine recovery point must be secured before any write, have the authorized D1 administrator capture and verify the current bookmark independently before running `inspect`. The two commands run consecutively without a pause. Record the UUID, UTC time, retention and bookmark privately. A later bookmark may already include the empty ledger. For an existing database, first record previous Worker versions, take an encrypted export and verify recovery below. Pause writes for incompatible migrations.

```sh
pnpm staging inspect --instance "$instance" --env staging
```

Review the pre-list bookmark and pending SQL against the [release migration directory](../packages/database/migrations/). A fresh database must show every numbered SQL file pending. Reconcile any existing history before proceeding.

```sh
pnpm staging migrate --instance "$instance" --env staging
pnpm staging inspect --instance "$instance" --env staging
```

Record the pre-apply bookmark, review Wrangler's prompt and then require zero pending migrations. Record the post-apply bookmark. In the verified D1 console compare the ordered names exactly with the release SQL filenames. Verify the expected triggers, a single menu-order row (version 1 on a fresh installation) and no foreign-key errors.

```sql
SELECT name FROM d1_migrations ORDER BY id;
SELECT name FROM sqlite_schema WHERE type = 'trigger' ORDER BY name;
SELECT id, order_version FROM menu_order;
PRAGMA foreign_key_check;
```

Both operator commands check the full ordered history before writing. Missing, extra or reordered entries block the operation. Use a matching checkout and investigate drift. Never edit the ledger, change applied SQL, disable triggers or apply SQL through another tool.

### API, accounts and Manager

1. Generate an independent high-entropy signing secret for this installation and environment in a password manager, for example 48 random bytes encoded as base64url. Run `pnpm staging secret --instance "$instance" --env staging` and enter `BETTER_AUTH_SECRET` only at Wrangler's hidden prompt. [Secret changes](https://developers.cloudflare.com/workers/configuration/secrets/) can activate a version immediately. Recheck public endpoints. Schedule rotation, expect reauthentication, test a fresh session and retire the old value. Never restore compromised signing material.
2. Run `pnpm staging deploy-api --instance "$instance" --env staging`. The wrapper checks the secret name and deploys with `--strict`. Verify the exact domain, `DB`, `MEDIA`, instance, environment, origins, `nodejs_compat`, hourly `17 * * * *` UTC schedule and disabled invocation logs. Confirm denial without Access. Authenticate through Access on the API host in a top-level tab first. Without an application session, `GET /api/v1/admin/session` must return `401 UNAUTHENTICATED`, no-store and a request ID.
3. For a new database run `pnpm user:create --instance "$instance" --env staging`. Explicitly select `owner` because the default is `user`. Use fictional identities and unique private passwords. Verify the profile and audit reference. Create separate fictional admin and user accounts for acceptance. Use the same approved target for operator recovery. Reconcile ambiguous results before retrying.
4. Run `pnpm staging deploy-manager --instance "$instance" --env staging`. The wrapper builds and verifies fresh assets locally before publishing. Verify the exact domain, record both version IDs and migration level, then `unset ORIENT_STAGING_API_TOKEN`. Close the private shell after verification. Ensure bootstrap privileges have been revoked.

## Response policies and smoke checks

### Access and assets

- In an unauthorized browser, verify both hosts block access, including direct requests for `/config.json` and fingerprinted assets. Check for alternate Worker endpoints. Verify TLS and HTTPS enforcement. Exclude API and configuration responses from cache overrides. Check for edge script injection incompatible with CSP.
- Authenticate through Access on the API and then the Manager. The browser sends the Manager [Access cookie](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/) on the same-origin configuration request. Expect `200` JSON with only the selected `apiBaseUrl` and `Cache-Control: no-store` before the session lookup. Check direct navigation and reload on `/account` and `/products`. After Access expiry, reauthenticate in top-level tabs and retry. Keep application authentication mandatory.
- Verify [SPA fallback](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/), revalidating HTML, MIME types, both themes and one-year immutable caching for fingerprinted JS, CSS and Inter WOFF2 assets. The staging packager disables public-directory copying and env-file loading and adds only configuration and [header rules](../../orient-system-management/infrastructure/cloudflare/_headers) to the checked build. Never upload the development build or Storybook.
- Confirm the Manager CSP starts from deny-all. Scripts, styles, fonts and forms use self. `img-src 'self' blob:` permits local image previews. Connections allow only self and the selected API. The API has a deny-all CSP. Both hosts deny framing and base URL injection, disable MIME sniffing, suppress referrers and disable camera, microphone and geolocation. HSTS covers each HTTPS staging host for one day without preload or subdomain inheritance. Local API responses omit HSTS.

### Preflight

Use the approved zone in a credential-free shell. These requests need no cookies and print only selected response headers.

```sh
api="https://api-staging.$ORIENT_STAGING_ZONE"
manager="https://manager-staging.$ORIENT_STAGING_ZONE"
categories=/api/v1/admin/categories
item="$categories/11111111-1111-4111-8111-111111111111"
orient_staging_preflight() {
  curl --disable --silent --show-error --output /dev/null --dump-header - \
    --request OPTIONS "$api$1" --header "Origin: $2" \
    --header "Access-Control-Request-Method: $3" \
    --header "Access-Control-Request-Headers: $4" |
    grep -Ei '^(HTTP/|access-control-allow-(origin|credentials|headers|methods):|vary:)'
}
orient_staging_preflight /api/auth/sign-in/email "$manager" POST content-type
orient_staging_preflight "$categories" "$manager" POST content-type,idempotency-key
orient_staging_preflight "$item" "$manager" PATCH content-type,idempotency-key
orient_staging_preflight "$item?expectedVersion=1" "$manager" DELETE idempotency-key
orient_staging_preflight "$categories" https://untrusted.invalid POST content-type,idempotency-key
```

Require 204, the exact Manager origin and credentials enabled for the first four requests. Login advertises Content-Type and GET, POST, PATCH, PUT and DELETE. Each category preflight advertises only its requested method plus Content-Type and Idempotency-Key. Require 403 without allow-origin for the last request. Reject Access challenges on valid preflights, duplicate headers and permissive origins.

### Authentication and edge CPU

1. Use fictional accounts. Check one successful login POST, no extra session handoff GET, host-only Secure HttpOnly SameSite=Lax application cookie and unchanged expiry after restoration. Verify the profile against D1. Confirm logout in one tab hides private views in both tabs and leaves an independent browser profile signed in. Exercise operator reset and revocation on a disposable account.
2. On the deployed API version, isolate successful login requests and wrong-password requests for existing active accounts in separate quiet measurement windows. Expect 200 and 401 `INVALID_EMAIL_OR_PASSWORD` respectively. Stay below rate and lockout thresholds. Use several fictional accounts and clear failures with successful logins. Check the [Worker CPU time and errors by outcome](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/) for each window. Record version, plan, effective budget, sample count, CPU P50/P99 and failures. Wall time and local benchmarks cannot establish CPU headroom.
3. Hold rollout for missing evidence, little headroom, any `exceededCpu` outcome, 1102 or unexpected 5xx. Review capacity, deploy an approved version on the appropriate plan and repeat both paths. Never weaken hashing to fit a plan. Keep invocation logs disabled. Never retain passwords, cookies, form bodies or unsanitized traces.

### Categories and durable idempotency

Use the [Categories contract](API-Contract.md#categories) with freshly created fictional actors and a unique run prefix. Use the Manager and an authenticated browser on its origin for direct API probes. Let the browser send cookies with `credentials: "include"`. Use `/api/v1/admin/categories` as the collection, append `/{id}` for items and use JSON for POST and PATCH. Generate one fresh UUID `Idempotency-Key` per new action. Keep the original key and exact request in memory only for deliberate replay and key-conflict probes. Never log keys, hashes or snapshots.

1. **Create and read.** As owner, create one category with the run prefix in its name, a distinct search term in its description and no products. Require 201, version 1 and zero products. GET its ID and compare the 200 response. Check a fresh-key duplicate with case or accent differences returns `409 CATEGORY_NAME_CONFLICT`.
2. **Replay.** Within 24 hours, resend the successful POST as the same actor with the original key and input. Expect the same 201 and body, a new request ID, unchanged expiry and still one category. Change the name under that key and expect `409 IDEMPOTENCY_CONFLICT`. Verify the original record remains intact.
3. **Search and paginate.** As admin, create ten more matching categories. Search the prefix with different case and accents. With `limit=10`, offsets 0, 10 and 20 must return 10, 1 and 0 disjoint items, total 11 each, ordered by normalized name then ID. Verify a description-only match is excluded. Check the Manager's pagination controls and refresh.
4. **Authorize.** An active `user` can list and read detail but sees no write controls. Submit otherwise valid POST, PATCH and DELETE requests as that user. Require `403 FORBIDDEN`. Behind Access without an application session require 401. Denials must leave data, audits and completions unchanged.
5. **Edit and conflict.** As admin, PATCH the first item with `expectedVersion: 1` and a changed description. Require 200 and version 2. Replay the identical PATCH and compare its original success. With new keys submit stale PATCH and DELETE requests at version 1. Both must return `409 VERSION_CONFLICT`. Verify the current detail and unchanged product count.
6. **Delete and reconcile.** As owner, DELETE the empty item with `?expectedVersion=2` and no body. Require empty 204, the same 204 on identical keyed replay and `404 NOT_FOUND` on a fresh detail GET. The item must leave the active list. Remove remaining test categories through authorized API actions after verification. Preserve audit history and let completions expire normally.

Before cleanup, use the verified staging D1 console for read-only checks. Substitute the fictional resource and actor IDs below. Compare before and after each probe in an isolated run. Restrict the actors to this test. Inspect neither credential columns nor stored response bodies.

```sql
SELECT version, deleted_at IS NOT NULL AS deleted
FROM categories WHERE id = '<first-category-id>';

SELECT actor_user_id, action, request_id
FROM audit_logs
WHERE resource_id = '<first-category-id>' AND action GLOB 'category.*'
ORDER BY rowid;

SELECT actor_id, operation, response_status, COUNT(*) AS completions,
       MIN(expires_at) AS first_expiry,
       MIN(expires_at - created_at) AS min_ttl_ms,
       MAX(expires_at - created_at) AS max_ttl_ms
FROM idempotency_records
WHERE actor_id IN ('<owner-id>', '<admin-id>', '<user-id>')
  AND operation GLOB 'catalog.category.*'
GROUP BY actor_id, operation, response_status;

PRAGMA foreign_key_check;
```

Require version 3 and a soft deletion, exactly one `category.created`, `category.updated` and `category.deleted` for the first item, with the original actors and request IDs. Expect one owner create (201), ten admin creates (201), one admin update (200) and one owner delete (204). Each completion lasts 86,400,000 ms. Compare `first_expiry` before and after each replay. Reject any extension, extra rows, duplicate effects, user completions or foreign-key errors. A true no-op edit, if tested separately, records a completion without an audit. Reconcile any ambiguity against [durable replay rules](005-idempotency.md#release-compatibility) before retrying.

### Scheduled work and monitoring

At minute 17 UTC each hour verify `access.cleanup`, `idempotency.cleanup` and `media.cleanup` on the selected API. Check [media page counts, backlog and retry behavior](006-media-recovery.md#ownership-and-maintenance). Check expired session, rate bucket and replay removal and investigate [sustained replay backlog](005-idempotency.md#retention-and-maintenance). Review latency percentiles, CPU, 5xx rates, sign-in 401s, 429s, `account.locked`, `session_compensation` and cleanup failures. Filter by instance, request ID, action, method, status, durationMs and failure. Use [bounded diagnostics](003-session-delivery.md#failure-handling). Retain only redacted evidence and the release decision.

### Media release checks

Before using the binding, verify migrations `0007_media_intents` and `0008_media_verification` and review every legacy asset lacking a verified generation. Halt on inconsistencies. Never infer ownership from a name or insert fake metadata. Verify that the correct Worker alone can access the private bucket. Use only synthetic fixtures after approval. Test the exact keyed multipart POST and DELETE preflights. Upload, verify private preview, attach, unpublish, clear and retire through the [API](API-Contract.md#media). Compare the returned bytes, provider SHA-256, audit and completion counts. Check static JPEG, PNG and WebP including transparency, the inclusive 2 MiB, 4096-pixel side and 12,000,000-pixel area limits, and rejection of animation. Confirm conditional creation, active and historical reference conflicts and authorized replay. Verify that DELETE returns 204 and blocks reads and association before scheduled erasure. Confirm a subsequent scheduled removal, retained tombstone and progressive checks. Track capped pending counts, oldest due age, failures and deferrals alongside CPU, latency and storage costs. Check both partial indexes on representative data before accepting the hourly capacity. Keep edge Access on all actual API requests. Test application publication only behind that policy. Anonymous edge access is a separate release decision.

## Menu qualification

No BE-06 migration is required. Before a separately authorized release verify the new binding, local build and exact target. Keep Cloudflare Access on both GETs and on actual PATCH requests. Exercise the [menu contract](API-Contract.md#menu) behind Access with synthetic data. Check the exact credentialed Manager preflight, user denial, credentialless public projection, currency and media eligibility. Verify a combined replacement, no-op, stale revision, same-key historical receipt, one effective audit and durable completion. Inspect D1 scans, temporary sorting, body and binding sizes, response sizes, CPU and latency near the [tested envelope](testing.md#menu-capacity). Confirm remote assertion markers and rollback. Local tests establish no anonymous edge access or production capacity.

## Backup, rollback and recovery

Stop rollout for wrong bindings, exposure, mismatched migrations, broken authentication, inconsistent audits or replay, policy regressions, failed cleanup, repeated errors or unacceptable latency relative to the previous release. Restrict Access, pause writes and retain sanitized evidence. Do not replay unconfirmed requests.

- **Application rollback.** In the selected account open each affected Worker's deployments, verify its exact staging name and domain, and roll back to the recorded compatible version. Check bindings, secrets, routes, cron, Manager configuration and headers separately. This leaves D1 unchanged. For a first release with no safe predecessor, keep access blocked and fix forward.
- **Media recovery.** Quiesce writers and scheduled jobs. Retain a coordinated encrypted copy of private objects, keys, checksums, generation markers and HTTP metadata with the database recovery point. Reconcile pending operations and later writes, including late puts, against retained retirement history. Use isolated recovery resources to verify every ready pair and all references before reopening. Keep unknown or mismatched objects private for review. Never drop a tombstone, infer finality from HEAD or rewind D1 independently of the bucket. Older Workers lack the current validation and maintenance policy. Preserve the additive schema and pause media traffic through rollback.
- **Database backup.** After target verification use the selected D1 dashboard's export feature. Store the export as sensitive data in separate encrypted, access-controlled backup storage outside Git. Record the timestamp, migration level, database UUID and [Time Travel bookmark](https://developers.cloudflare.com/d1/reference/time-travel/). Check the actual retention window. Rehearse import into a new isolated recovery database and check migration history, constraints, triggers, audit integrity and access invariants without exposing records.
- **Database recovery.** Prefer a tested forward migration. If restoration is necessary, obtain approval for data loss after the chosen time. Reconfirm account, database name and UUID with `inspect`, stop writers and scheduled changes, capture another bookmark and restore the selected staging D1 to the recorded point using Time Travel. Verify migrations, last active owner, locks, revocations, audit history and idempotency records. Recovery can resurrect old credentials or sessions and remove recent completions. Reconcile uncertain writes before accepting retries. Reconcile security changes, rotate signing material as needed and repeat smoke checks with compatible Workers before reopening access.

## Deferred provisioning and release refinements

See [platform owner provisioning](../specifications/access/Platform-Owner-Provisioning.md) and [release identification](../../specifications/Release-Identification.md) for future work. The existing manual first-account procedure, current role policies and release inventory remain in force. Do not seed a default password, hard-code a personal account, assume matching deployed component versions or perform remote changes from these plans. The [post-staging roadmap](../../specifications/Post-Staging-Roadmap.md) records remaining qualification work separately from product development.
