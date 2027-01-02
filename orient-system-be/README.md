# Orient System backend

Manager Access, Categories, Products, Media and Menu run on Hono with Better Auth and dedicated Cloudflare D1 and R2 bindings. See the [Manager API contract](documents/API-Contract.md) and [architecture](../specifications/all/Architecture.md#4-internal-backend-architecture). The [backend decisions](documents/README.md) explain the technical choices. Roles are lowercase. Owners and admins have equal authority for this increment.

## Application boundaries

`apps/api/src/index.ts` exports fetch and scheduled cleanup. Register independent routers in `app.ts`. Only request metadata, safe logging, error mapping and basic response hardening are global. The two Manager route groups share origin, CORS and no-store policies. The 8192-byte default has two exceptions, bounded media upload and the 128 KiB menu order PATCH. The administrative group and logout require a verified session. Resolve services from request bindings. Never cache an actor, secret or database handle across installations.

Use the public access factory and shared session guard for protected routes. Keep transport validation and DTOs in presentation, use cases and ports in application, rules in domain and provider or database details in infrastructure. Operator actions enter through a separate module entry point. Relative TypeScript imports work across the Worker, Vitest and Node scripts without runtime aliases.

## Local setup

For manual testing with both services, follow the [repository setup guide](../README.md#first-setup). Run `./dev setup` once from the repository root, then `./dev` or `./dev --login`. The commands below cover this package independently.

Run commands in `orient-system-be`. Use Node 22.22.2+, 24.15+ or 26 and pnpm 10.34.10. The root package owns dependencies for the Worker, contracts, database and scripts. On a machine with dependencies already installed, `node --run check` and `node --run dev` also work without a global pnpm.

```sh
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm check
```

Create a unique local signing secret once per checkout. This command refuses to overwrite an existing file.

```sh
node -e 'require("node:fs").writeFileSync(".dev.vars", "BETTER_AUTH_SECRET="+require("node:crypto").randomBytes(48).toString("base64url")+"\n",{flag:"wx",mode:0o600})'
```

The checked-in Wrangler config is for a fictional local installation. Confirm the D1 UUID against the selected config. Use fictional data and select `owner` for the first account.

```sh
pnpm user:create --instance demo --env local
pnpm user:reset-password --instance demo --env local
pnpm dev
```

Run the reset command only when recovery is needed. Keep the verified audit reference with the private operator record. Both scripts require a terminal, an explicit installation and environment, the database ID and a repeated hidden password. They refuse password arguments. Confirm identity independently before reset. Duplicate email addresses fail without overwriting the existing account.

Use `https://localhost:8787` with the local Wrangler certificate. The configured Manager origin is `https://localhost:5173`. Browser requests use `credentials: "include"`. Send the exact Manager Origin on mutations. Use JSON for login and profile edits. Logout needs no body. Responses use `Cache-Control: no-store`.

See the [API contract](documents/API-Contract.md) for request fields, role permissions, response examples and error handling.

| Method | Path                       | Behavior                                                                                                                 |
| ------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| POST   | `/api/auth/sign-in/email`  | Accepts email and password. Sets the session cookie and returns `redirect: false` with the user and expiry under `data`. |
| GET    | `/api/v1/admin/session`    | Returns the current domain user and UTC expiresAt under data.                                                            |
| PATCH  | `/api/v1/admin/users/me`   | Changes only the authenticated user's name.                                                                              |
| PATCH  | `/api/v1/admin/users/{id}` | Owners and admins can change name, role and active status. At least one field is required.                               |
| POST   | `/api/auth/sign-out`       | Revokes the signed-in session and clears its cookie. Other devices remain signed in.                                     |

The [Categories](documents/API-Contract.md#categories) and [Products](documents/API-Contract.md#products) APIs expose GET and POST at `/api/v1/admin/categories` and `/api/v1/admin/products`. Append `/{id}` for GET, PATCH and DELETE. All active roles can read. Owner and admin mutations require `Idempotency-Key`. Send JSON for creation and editing. DELETE takes `expectedVersion` in the query and no body.

A handled sign-in failure never forwards a cookie. After confirmed issuance, a failed lookup or response preparation triggers best-effort removal of that single session. The login timestamp can already have committed. See [session delivery, diagnostics and security risks](documents/003-session-delivery.md).

[Menu](documents/API-Contract.md#menu) provides the full staff snapshot, a keyed owner/admin order replacement and a credentialless public projection. Configure the nonsecret `CURRENCY` in each installation manifest. The supported codes are `PYG` (demo and staging example) and `USD`. Leave it out of `.dev.vars`. Prices remain integer minor units. No conversion or settings API is provided. Check the [technical envelope](documents/004-catalog-persistence.md#menu-snapshots-and-query-plans) before large imports.

[Media](documents/API-Contract.md#media) uses a single private `MEDIA` R2 binding alongside `DB`. Local Wrangler emulates `orient-demo-local-media` and stores development data separately from the ephemeral test bindings. No R2 token or remote bucket is needed locally. Apply migrations through `0008_media_verification` before running this revision. Use only synthetic images locally and keep the development server on loopback. See [recovery](documents/006-media-recovery.md) before changing either resource.

Use the session returned by sign-in immediately. GET `/api/v1/admin/session` restores or revalidates an existing session. Both operations return the same `data` shape. The host-only cookie is Secure, HttpOnly and SameSite=Lax.

Run `pnpm --silent openapi` to emit OpenAPI 3.1 JSON for the 22 Access, category, product, media and menu operations, including cookies, headers, rate limits and error shapes. The two authentication operations use Better Auth's server API. Its token and technical identity stay out of the JSON response. Wrong passwords, stale login writes, missing accounts, inactive accounts and missing profiles return the same native `INVALID_EMAIL_OR_PASSWORD` response. No catch-all auth handler, signup, password change, public recovery, user listing or test actor is exposed.

## Consistency and security decisions

- Better Auth owns the immutable email, credential and sessions. Normalize email by trimming and lowercasing. The profile owns its UUID, role and display name. A trigger synchronizes the name to the identity. Names allow 1–120 characters after trimming and exclude control characters.
- New passwords require six Unicode code points and fit Better Auth's limit of 128 UTF-16 code units. The application passes the password unchanged to the library. Six characters are weak. Use long unique passwords and deliver them privately through a verified channel.
- The API limits sign-in to 20 requests per source IP per UTC minute using Cloudflare's trusted connecting IP. Missing IPs share a fallback bucket. Adjust after observing traffic behind shared networks. Rate-limited and malformed requests never increment the account counter. The hourly job clears old buckets.
- Only a failed Better Auth password verification increments an active account's counter. Ten consecutive failures persistently lock any account, including the last owner. A correct login clears earlier failures. Targeted lockout remains a denial-of-service risk. Monitor the `account.locked` event and keep an authorized operator available.
- D1 checks the access version captured before verification when inserting a session or recording a failure. Deactivation, lockout and reset change the version and delete sessions atomically. Login success and counter reset share one insert transaction. A guarded PATCH rechecks the actor inside the write. Triggers reject last-owner removal and reactivation of locked accounts. The audit insert depends on the preceding update count within the same [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch).
- Creation stages a native Better Auth signup in memory with automatic sign-in disabled. One D1 batch persists the linked records and audit entry. Recovery uses Better Auth's password API and internal adapter. Its update triggers revocation, lock clearing and auditing. Administrative deactivation survives reset. After a timeout or an unconfirmed result, inspect the profile status, session count and audit events before retrying. Never print the credential or token columns.
- [Session refresh](https://better-auth.com/docs/concepts/session-management) and cookie caching are disabled. The signed-cookie helper is server-only. A single join checks the active profile and session before Better Auth could discard an expired row. The deadline is inclusive for denial at exactly 604800 seconds. Recognized expired cookies yield `SESSION_EXPIRED`. Missing, discarded, invalid, revoked or purged cookies yield `UNAUTHENTICATED`. The hourly cron removes sessions expired for at least an hour, normally retaining expired rows for one to two hours. Cleanup never determines authorization.

## Installation and remote operations

Use the [staging runbook](documents/staging.md) for the private template, Access, D1, permissions, checkpoints, secrets, smoke tests and recovery. Run `pnpm staging dry-run --instance example --env staging` to verify both bundles locally after installing both packages. Keep a separate Worker pair, dedicated database, private media bucket, domain pair and signing secret per installation and environment. Use the checked-in demo only for local emulation.

For operator commands select an explicit `--instance` and `--env`. Except for the local demo, the config path is `infrastructure/cloudflare/<instance>.<env>.private.json`. Remote targets require the exact account, a sole remote D1 binding named `DB`, no preview overrides and D1 verification by name and UUID. Staging additionally requires its own pinned inventory and `ORIENT_STAGING_API_TOKEN`. Production operators use separate `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` credentials and type `PRODUCTION` separately. The staging release command cannot target production.

Use a clean shell for each environment. Remote operators reject competing Cloudflare credentials, auth profiles and API overrides before contacting Cloudflare. Remove all `ORIENT_STAGING_*` settings before production operator use. Both account creation and reset require the ordered D1 migration history to match the [release SQL files](packages/database/migrations/) exactly. Stop on drift and reconcile the checkout and database with the [staging recovery procedure](documents/staging.md#backup-rollback-and-recovery).

## Verification

`pnpm check` runs separate Worker and full-project TypeScript checks, ESLint, Prettier and Vitest. See the [Access verification map](documents/testing.md#access-verification). Tests exercise the policies, input and output contracts, operator targeting, two isolated Workers, real Better Auth cookies, replay, concurrent lockout, last-owner protection, in-flight credential changes, failing writes and database outages. `pnpm bundle` runs Wrangler in dry-run mode. Run `pnpm coverage` for the measured suite and `pnpm --silent openapi` for the generated document. The [CI workflow](../.github/workflows/backend.yml) combines static checks with one instrumented run, contract generation and a dry-run bundle. See [testing and coverage](documents/testing.md) for thresholds, reports and workerd limitations.

Generate schema migrations with `pnpm db:generate`. Use a custom Drizzle migration for triggers. Apply SQL with Wrangler only. When upgrading [Better Auth 1.7.31](documents/002-access-consistency.md#provider-upgrades), recheck the adapter schema, password behavior, session hook fields, signed cookie verification, login response filtering and logout failure handling.
