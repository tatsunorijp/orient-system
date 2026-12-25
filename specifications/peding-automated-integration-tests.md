# P1.5 — Automated real Backend and Manager integration tests

**Deferred by the project owner in Phase 04.1.** This is a specification for a future increment. No full-stack runner, command or CI job has been added. Keep the [Backend suite](../orient-system-be/documents/testing.md), [Manager suite](../orient-system-management/documents/testing.md), manual local launcher and staging bundle checks independent.

## Target environment and runner

- Start the actual Worker in a local Cloudflare-compatible runtime. Create a fresh isolated D1 store for each fictional installation, apply the versioned SQL migrations and create fictional accounts through the supported operator use cases. Use separate secrets, databases, domains and configurations.
- Serve the built Manager with installation-specific public configuration and SPA fallback. Use distinct HTTPS origins under the same site within each installation. Trust an ephemeral certificate only inside the isolated test environment. Keep normal TLS verification, cookie attributes, CSRF, CORS and login limits intact.
- Use Playwright browser contexts to exercise the real API, browser cookie jar and navigation. Do not intercept authentication requests, replace responses, inject session cookies or introduce public test-only endpoints. Use separate pages in the same context for tabs and independent contexts for different devices.
- Generate ephemeral secrets and keys, restrict temporary file permissions, redact output and avoid traces containing credentials, cookies or private forms. Reserve isolated ports, wait for bounded readiness checks and observable state transitions, and clean up servers, browser profiles, D1, certificates and temporary configuration on success, error and interruption. Avoid arbitrary sleeps and real Cloudflare resources.

## Required scenarios

1. Sign in with valid credentials and display the authenticated profile.
2. Reject invalid credentials with the generic denial and no issued cookie.
3. Visit a protected path while signed out. Withhold private content and retain only a safe destination.
4. Restore the session after refresh without renewing its seven-day deadline.
5. Navigate directly to a protected SPA route using an existing cookie.
6. Sign out and verify server-side revocation of that session. A second independent session remains valid.
7. Exercise expiry using controlled time or an isolated database fixture. Distinguish recognized expiry from a missing or purged cookie. Never shorten the production lifetime.
8. Deactivate a fictional user through an authorized operation and verify loss of access and session invalidation.
9. Verify persistent lockout and revocation after ten consecutive failed password attempts. Isolate the IP rate-limit window from this scenario.
10. Use operator password recovery, check audit and revocation, then sign in with the new password. Preserve administrative deactivation.
11. Verify login, logout, account switching and reconciliation across real browser tabs.
12. Verify independent installations cannot read or mutate one another's records or use one another's sessions.
13. Reject unauthorized origins on preflight and actual requests.
14. Verify credentialed CORS, exact origin matching, allowed headers and exposed request metadata.
15. Verify host-only Secure, HttpOnly, SameSite=Lax cookies with the expected path, lifetime and clearing behavior without printing values.
16. Interrupt and restore the local Backend. Verify private content stays hidden until recovery and uncertain writes are never automatically replayed.
17. Count real requests around successful sign-in and login-page restoration. Verify a single handoff without an unnecessary session GET.

## Delivery and evidence

Expose a single reproducible local command from a clean checkout and document it with prerequisites, fixture lifecycle and failure diagnostics. Add a read-only GitHub Actions job on relevant Backend, Manager, shared integration and workflow changes. Install from both frozen lockfiles and retain the existing independent quality gates and coverage thresholds. Publish only sanitized evidence. Document any timing or failure cases that need deterministic component or Backend tests, identify those tests and explain the browser limitation.

Today, run `./dev setup`, `./dev --check`, `./dev user` once for a fictional account, then `./dev` from the repository root for the [manual HTTPS checks](../orient-system-management/documents/testing.md#local-https-smoke-test). These commands do not automate the scenarios above.
