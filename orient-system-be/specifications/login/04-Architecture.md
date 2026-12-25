# 04 — Architecture and security

**Version 0.3** · Initial backend · December 23, 2026

## Decisions from the general documentation

| Area                   | Choice                                                                |
| ---------------------- | --------------------------------------------------------------------- |
| Language               | TypeScript in strict mode                                             |
| Backend                | Hono on Cloudflare Workers                                            |
| Authentication         | Better Auth                                                           |
| Database               | Dedicated Cloudflare D1 per installation and environment              |
| ORM and migrations     | Drizzle ORM and Drizzle Kit. Apply migrations with Wrangler           |
| Contracts              | Zod and OpenAPI 3.1 for all five endpoints                            |
| Workspace              | pnpm and Workspaces                                                   |
| Tests                  | Vitest with Workers/D1, then Playwright once the Manager is available |
| Quality and deployment | ESLint, Prettier, tsc, Wrangler, and GitHub Actions                   |

The [architecture](../../../specifications/all/Architecture.md#4-internal-backend-architecture) defines the confirmed stack and module boundaries. The [manifest](../../package.json) pins versions. Integration tests use local workerd and emulated D1. Remote smoke tests remain pending.

## Organization

The application registers access through its [public entry point](../../apps/api/src/modules/access/index.ts). A separate operator entry point composes provisioning and recovery outside the HTTP router. Presentation validates transport data and maps domain dates to UTC strings. Application operations receive session, profile and account ports. The domain defines the actor, policy and failures. Adapters keep Better Auth, Drizzle and guarded D1 operations outside the inner layers.

## Request flow

```mermaid
flowchart TD
    M[Manager] --> W[Hono API Worker]
    W --> A[Better Auth adapter]
    A --> D[(Installation D1 database)]
    W --> G[Session guard]
    G --> A
    G --> U[Active profile and ActorContext]
    U --> D
    U --> P[AuthorizationPolicy]
    P --> R[Protected use case]
    R --> D
```

The general documents propose illustrative domains for the website (`orientfood.com.py`), Manager (`admin.orientfood.com.py`), and API (`api.orientfood.com.py`). Use host-only API cookies and never share them across customers. The Manager sends credentials on cross-origin requests. CORS allows only configured origins. Validate actual domains, HTTPS, and browser behavior. Never combine wildcards with credentials.

## Sessions and Better Auth

Better Auth 1.7.31 uses `expiresIn: 604800`, `disableSessionRefresh: true` and disabled cookie caching. Recheck the following integrations on upgrades.

| Boundary                                         | Reason and regression check                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password verification and session creation hooks | Count only failed library verifications for eligible snapshots. Reject a missing or different subject. Carry the pre-verification access version and force a deadline relative to creation. Test stale failures, stale inserts, lockout and exact expiry.                                                                               |
| Signed cookie helper                             | A pathless server endpoint calls `getSignedCookie` with the configured cookie name and secret. Standard session retrieval can discard expired rows before classification. Test tampering, different secrets and expiry before and after cleanup.                                                                                        |
| Sign-in and logout                               | Use the newly issued token internally to load the committed session and domain profile through the same join as session lookup. Validate the public response before forwarding the cookie. Native logout catches adapter errors. Confirm the session row is absent before reporting success or forwarding clearing cookies.             |
| Staged signup                                    | The memory adapter and disabled auto-sign-in stage the identity and credential. Persist them with the profile and audit in one D1 batch. Test duplicate email and failed audit rollback.                                                                                                                                                |
| Operator recovery                                | The provider reset flow expects a token. `setPassword` needs a session and cannot replace an existing credential. Use the isolated internal adapter and provider password API. Verify the saved credential, profile version and lock state, audit reference and absence of sessions. Test locked and deactivated accounts and rollback. |

For each application route, validate the credential and expiration on the server, load the current profile and confirm it is active, create ActorContext, authorize the action and target, then run the use case. Caching must never bypass revocation. Inactive accounts and accounts without profiles cannot obtain usable sessions. The session insert commits lastLoginAt before browser delivery. See [partial failure handling and log categories](../../documents/003-session-delivery.md). Owner and Admin share the same policy. Only the Owner will control feature activation in the future. The guard must deny access by default, including when dependencies fail. Never report a database error as session expiration.

### Expiration classification

After signature verification, one join checks the token, identity, profile and access version. The domain rejects inactive accounts and denies access at or after the exact deadline. A recognizable expired session yields `SESSION_EXPIRED`. A missing, invalid, revoked or purged credential yields `UNAUTHENTICATED`. Hourly cleanup removes rows expired for at least an hour. Scheduling delays can extend retention without extending access.

## Consistency and audit

Snapshot the active subject and version before verification. Guard failure increments by version and active status. A successful session insert checks the same guard in D1 and resets the counter. The `STALE_LOGIN` abort maps to generic login denial. Other unrecognized exceptions fail closed with a sanitized 503. Deactivation, lockout and credential replacement advance the version and revoke sessions in triggers. Protected writes recheck the current session, role and deadline inside the update using the later of Worker and D1 time.

For critical mutations, commit a minimal action, resource ID, actor ID when available, request or operation ID and timestamp with the mutation. Profile edits condition the audit insert on the preceding update count. Lockout attaches the originating request ID to the trigger-created event in the same batch. Recovery reports the trigger-generated audit reference after verification. Creation supplies its operation ID up front. Reconcile uncertain outcomes against audit and account state before retrying. Keep diagnostic logs separate, with route templates, request IDs, status, duration and bounded failure categories. Never serialize raw exceptions or request data.

## Required administrative scripts

Deliver two reusable scripts in `infrastructure/scripts/` with instructions for local and authorized remote execution. See the [operator guide](../../README.md#installation-and-remote-operations) for exact target and safety requirements.

```bash
pnpm user:create --instance demo --env local
pnpm user:reset-password --instance demo --env local
```

The first script collects name, email, role (`owner`, `admin`, `user`), and a password through protected input. Create the Better Auth identity and linked domain profile with an automatic UUID, isActive=true, a zero counter, and lockedAt=null. Use private operator instructions for the initial Owner. File 02 shows fictional data. If the email exists, fail without duplicating or overwriting data. Keep real credentials out of fixtures.

The second script collects email and a new password through protected input. The operator must verify the account holder's identity outside the system. The script must work even when all administrators are locked out, independently of Manager sessions. Require at least six characters, update the credential through a supported Better Auth mechanism, revoke all sessions, reset the counter, and clear the lock. Restore isActive=true for accounts locked by failed attempts. Administratively deactivated accounts stay inactive until administrative reactivation. Write a sanitized audit record and report success only after verifying all invariants. Never recover the old password, edit hashes with ad hoc SQL, or create a public reset.

Both scripts require an operator with restricted infrastructure access, explicit instance and environment selection, D1 binding confirmation, and additional production confirmation. Accept passwords through a hidden prompt or secure secret. Keep them out of shell arguments, logs, and Git. Validate remote D1 execution. Do not assume Node can access the Worker binding directly. Any required protected server-side mechanism must be inaccessible to the public and unavailable to the Manager. Do not add email services. Validate secure credential delivery and any temporary credential or mandatory password change before production without automatically expanding the MVP.

## Password and lockout policy

Set the six-character minimum in Better Auth and the scripts. “Digits” refers to length. No further composition rules apply. Confirm the option, maximum supported length, and compatibility with the pinned version. Prevent native password-change routes from bypassing the rule. Such short passwords carry high risk and are inadvisable for production.

The access module must persist consecutive failures per identity using the `failedLoginAttempts` and `lockedAt` fields alongside `isActive`. Validate the Better Auth hook or integration so it counts only genuine password failures, prevents enumeration, and issues no usable session before confirming an active profile.

Concurrent operations must have serializable effects per account. Preserve every increment, lock on failure ten, and prevent usable sessions after lockout, reset, or deactivation, including logins in progress. Valid login clears the counter only while the account remains active. A concurrent reset must prevent use of the previous credential and discard failures associated with the replaced credential. Avoid isolated prechecks followed by unprotected writes.

Origin-based rate limiting and automation controls supplement the global account counter. Choose operating parameters after testing and retain the limit of 10. Lockout can enable targeted denial of service. Record alerts and audit events and maintain protected recovery. Never add timed unlocking or an unlock endpoint independent of password reset.

## D1 consistency and the last Owner

Lockout, deactivation, and reset must invalidate sessions and block new usable sessions during mutations. On partial failure, deny access, report failure, and plan reconciliation. D1 lacks traditional interactive transactions. `batch()` is atomic for supported statements, but an UPDATE affecting zero rows does not automatically fail ([Architecture.md](../../../specifications/all/Architecture.md) §4.2). Test the strategy against real Workers/D1 behavior. Do not assume multiple library calls are atomic.

Prevent both Owner and Admin from intentionally removing the last active Owner through deactivation or a role change. Automatic lockout applies even to the last Owner, potentially leaving no active Owner until protected recovery. Never ignore the tenth failure to preserve an Owner. Read the current role on every authorization check.

## Minimum security requirements

- Require HTTPS, separate Better Auth secrets per instance and environment, and isolated D1 bindings. Keep real data out of tests and secrets out of Git.
- Delegate hashing and tokens to the library. Exclude passwords, tokens, cookies, and hashes from logs and profile responses.
- Use host-only HttpOnly, Secure, SameSite=Lax cookies, a CORS allowlist, Origin/CSRF checks, rate limiting, and input validation. Require six characters and lock after ten consecutive failures per account. Sign-in is limited to 20 attempts per source IP per UTC minute.
- Disable public registration and unauthorized native routes, including paths that bypass user editing, reset, or active account checks.
- Authorize on the backend. Prevent mass assignment, privilege escalation, and IDOR. Protect the last active Owner against intentional administrative removal. Automatic lockout allows scripted recovery.
- Structure logs around requestId, action, status, and minimal context. Audit critical edits, deactivations, and resets without secrets. Use the general AuditLog model as a reference. Define a minimal mechanism for this phase without requiring a full query module.
- Prevent public caching of administrative data and session caching that delays revocation. No test actor adapter is registered.
- Keep the Manager and administrative API private until authentication and security tests pass.

## Deployment validation

Run the [local checks](05-Acceptance-Criteria.md#local-verification-map) before staging. Validate actual domain cookies, Worker CPU limits, remote D1 targeting, recovery, audit rollback, cleanup scheduling and private credential delivery with fictional staging accounts before rollout.

## References

See general [Architecture.md](../../../specifications/all/Architecture.md) §§2–5, 8–9, and 11, [Models.md](../../../specifications/all/Models.md) §7, and [API.md](../../../specifications/all/API.md) §§1.2 and 3. Earlier technical references include [Better Auth sessions](https://better-auth.com/docs/concepts/session-management), [Options](https://better-auth.com/docs/reference/options), [Email & Password](https://better-auth.com/docs/authentication/email-password), [Cloudflare D1 API](https://developers.cloudflare.com/d1/worker-api/d1-database/), and [Drizzle D1](https://orm.drizzle.team/docs/sqlite/connect-cloudflare-d1). For upgrade checks, compare the pinned package source and behavior against the integration tests.
