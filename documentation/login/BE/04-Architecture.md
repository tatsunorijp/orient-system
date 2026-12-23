# 04 — Architecture and security

**Version 0.3** · Initial backend · December 23, 2026

## Decisions from the general documentation

| Area | Choice |
|---|---|
| Language | TypeScript in strict mode |
| Backend | Hono on Cloudflare Workers |
| Authentication | Better Auth |
| Database | Dedicated Cloudflare D1 per installation and environment |
| ORM and migrations | Drizzle ORM and Drizzle Kit. Apply migrations with Wrangler |
| Contracts | Zod and OpenAPI 3.1 for application endpoints |
| Workspace | pnpm and Workspaces |
| Tests | Vitest with Workers/D1, then Playwright once the Manager is available |
| Quality and deployment | ESLint, Prettier, tsc, Wrangler, and GitHub Actions |

Architecture.md v0.4 proposes this stack. Versions have yet to be pinned and compatibility tested. Keep a modular monolith with common code and dedicated resources per customer. Exclude microservices, tenantId, email integration, and AI. The React/Vite Manager will use the project's own UI components. Integration is deferred.

## Organization

Keep the general workspace structure and implement `access` first. The following directory structure is a proposal.

```text
apps/
  api/
    src/
      modules/
        access/
          presentation/     # Routes, DTOs, validation, and HTTP mapping
          application/      # Queries, editing, provisioning, reset, and policies
          domain/           # User, UserRole, rules, and required ports
          infrastructure/   # Better Auth adapter and repositories
      shared/               # Errors, middleware, clock, and IDs
packages/
  contracts/                # Zod schemas, DTOs, enums, and OpenAPI
  database/                 # Drizzle schema, migrations, and adapters
  config/                   # Shared tooling
infrastructure/
  cloudflare/               # Wrangler configuration per instance
  scripts/                  # Provisioning and administrative operations
  instances/                # Non-sensitive manifests
tests/                      # Integration and contract tests
```

Avoid unused abstractions. Inject dependencies at the composition root. Keep the domain and application layers independent of Hono, Drizzle, and the Cloudflare runtime. Better Auth manages credentials and sessions. The adapter resolves identities to domain profiles. Centralize access through a server-validated `ActorContext` and the `AuthorizationPolicy` interface. Never trust client-supplied roles or actors.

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

Architecture.md §4.1 proposes `expiresIn: 604800` and `disableSessionRefresh: true`. Avoid cookie caches that delay revocation. Confirm option names and behavior against the pinned version. Use the server clock as the source of truth. Create a new session on each successful login and preserve earlier sessions. This increment excludes refresh, automatic rotation that extends expiration, localStorage, and an additional Manager Bearer token.

For each application route, validate the credential and expiration on the server, load the current profile and confirm it is active, create ActorContext, authorize the action and target, then run the use case. Caching must never bypass revocation. Inactive accounts and accounts without profiles cannot obtain usable sessions. Update lastLoginAt only after successful login. Owner and Admin share the same policy. Only the Owner will control feature activation in the future. The guard must deny access by default, including when dependencies fail. Never report a database error as session expiration.

### Expiration classification

A proof of concept must establish whether the Better Auth version and adapter distinguish expired sessions from missing or invalid sessions before automatic record removal. Prefer a library-supported result. If the library makes no distinction, evaluate an internal lookup before cleanup for credentials already validated against Better Auth's format and signature, or retain minimal expiration metadata for a limited time. Do not store a second usable credential. Never trust unvalidated client tokens, timestamps, or expiration claims. Never fall back to an expired or revoked record for authentication.

Retention and cleanup must prevent unlimited growth and protect privacy. Duration and strategy remain open. Avoid retaining raw expired tokens longer than the library requires. If the browser removed the expired cookie or the record is no longer recognizable, return 401 `UNAUTHENTICATED`. Test `SESSION_EXPIRED` with a recognized token still presented after expiration. Never extend a session to classify an error. If no supported strategy can make this distinction, record the technical blocker and revisit the contract before acceptance. Do not assume unsupported framework capabilities.

## Required administrative scripts

Deliver two reusable scripts in `infrastructure/scripts/` with instructions for local and authorized remote execution. The following commands are proposals awaiting implementation.

```bash
pnpm user:create --instance orient-food --env local
pnpm user:reset-password --instance orient-food --env local
```

The first script collects name, email, role (`owner`, `admin`, `user`), and a password through protected input. Create the Better Auth identity and linked domain profile with an automatic UUID, isActive=true, a zero counter, and lockedAt=null. Use the values in file 02 for the initial Owner. If the email exists, fail without duplicating or overwriting data. Keep real credentials out of fixtures.

The second script collects email and a new password through protected input. The operator must verify the account holder's identity outside the system. The script must work even when all administrators are locked out, independently of Manager sessions. Require at least six characters, update the credential through a supported Better Auth mechanism, revoke all sessions, reset the counter, and clear the lock. Restore isActive=true for accounts locked by failed attempts. Administratively deactivated accounts stay inactive until administrative reactivation. Write a sanitized audit record and report success only after verifying all invariants. Never recover the old password, edit hashes with ad hoc SQL, or create a public reset.

Both scripts require an operator with restricted infrastructure access, explicit instance and environment selection, D1 binding confirmation, and additional production confirmation. Accept passwords through a hidden prompt or secure secret. Keep them out of shell arguments, logs, and Git. Validate remote D1 execution. Do not assume Node can access the Worker binding directly. Any required protected server-side mechanism must be inaccessible to the public and unavailable to the Manager. Do not add email services. Validate secure credential delivery and any temporary credential or mandatory password change before production without automatically expanding the MVP.

## Password and lockout policy

Set the six-character minimum in Better Auth and the scripts. “Digits” refers to length. No further composition rules apply. Confirm the option, maximum supported length, and compatibility with the pinned version. Prevent native password-change routes from bypassing the rule. Such short passwords carry high risk and are inadvisable for production.

The access module must persist consecutive failures per identity using the proposed `failedLoginAttempts` and `lockedAt` fields alongside `isActive`. Validate the Better Auth hook or integration so it counts only genuine password failures, prevents enumeration, and issues no usable session before confirming an active profile.

Concurrent operations must have serializable effects per account. Preserve every increment, lock on failure ten, and prevent usable sessions after lockout, reset, or deactivation, including logins in progress. Valid login clears the counter only while the account remains active. A concurrent reset must prevent use of the previous credential and discard failures associated with the replaced credential. Avoid isolated prechecks followed by unprotected writes.

Origin-based rate limiting and automation controls supplement the global account counter. Choose operating parameters after testing and retain the limit of 10. Lockout can enable targeted denial of service. Record alerts and audit events and maintain protected recovery. Never add timed unlocking or an unlock endpoint independent of password reset.

## D1 consistency and the last Owner

Lockout, deactivation, and reset must invalidate sessions and block new usable sessions during mutations. On partial failure, deny access, report failure, and plan reconciliation. D1 lacks traditional interactive transactions. `batch()` is atomic for supported statements, but an UPDATE affecting zero rows does not automatically fail (Architecture.md §4.2). Test the strategy against real Workers/D1 behavior. Do not assume multiple library calls are atomic.

Prevent both Owner and Admin from intentionally removing the last active Owner through deactivation or a role change. Automatic lockout applies even to the last Owner, potentially leaving no active Owner until protected recovery. Never ignore the tenth failure to preserve an Owner. Read the current role on every authorization check.

## Minimum security requirements

- Require HTTPS, separate Better Auth secrets per instance and environment, and isolated D1 bindings. Keep real data out of tests and secrets out of Git.
- Delegate hashing and tokens to the library. Exclude passwords, tokens, cookies, and hashes from logs and profile responses.
- Use host-only HttpOnly, Secure, SameSite=Lax cookies, a CORS allowlist, Origin/CSRF checks, rate limiting, and input validation. Require six characters and lock after ten consecutive failures per account. Additional origin limits remain open.
- Disable public registration and unauthorized native routes, including paths that bypass user editing, reset, or active account checks.
- Authorize on the backend. Prevent mass assignment, privilege escalation, and IDOR. Protect the last active Owner against intentional administrative removal. Automatic lockout allows scripted recovery.
- Structure logs around requestId, action, status, and minimal context. Audit critical edits, deactivations, and resets without secrets. Use the general AuditLog model as a reference. Define a minimal mechanism for this phase without requiring a full query module.
- Prevent public caching of administrative data and session caching that delays revocation. Allow the test actor adapter only outside production. Deny it in production.
- Keep the Manager and administrative API private until authentication and security tests pass.

## Proposed implementation order

1. Set up the workspace, Hono Worker, D1/Drizzle, and tests. Pin Better Auth and verify compatibility, schema, migrations, fixed sessions, expiration classification, and revocation.
2. Create the identity and profile schema, reusable creation script, and manual Owner provisioning. Use fictional fixtures for tests.
3. Mount Better Auth and implement login, the guard, session lookup, and logout. Protect a test route.
4. Implement profile and user editing including roles, equal Owner and Admin authorization, the counter and tenth-failure lockout, deactivation, and reset script. Test concurrency and recovery of a locked last Owner.
5. Run contract, security, and isolation tests with two instances. Record technical decisions before integrating the Manager.

## References

See general Architecture.md §§2–5, 8–9, and 11, Models.md §7, and API.md §§1.2 and 3. Earlier technical references include [Better Auth sessions](https://better-auth.com/docs/concepts/session-management), [Options](https://better-auth.com/docs/reference/options), [Email & Password](https://better-auth.com/docs/authentication/email-password), [Cloudflare D1 API](https://developers.cloudflare.com/d1/worker-api/d1-database/), and [Drizzle D1](https://orm.drizzle.team/docs/sqlite/connect-cloudflare-d1). These links await validation. No version was tested in this revision.
