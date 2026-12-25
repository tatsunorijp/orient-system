# 003 — Session delivery and operational failures

**Decision for Manager access**

## Issuance boundary

Sign-in takes a credential snapshot and still asks Better Auth to verify the password when no eligible profile exists. The insert trigger checks the subject's access version. Only a successful provider call returning a nonempty new token creates a handle with two operations, `load` and `discard`. Both close over that token at the adapter. Neither uses the incoming cookie, an account-wide delete or a search for the newest session.

The application controls the lifetime of the handle. It loads the matching committed profile, checks active status and the exclusive deadline with the injected clock, then awaits the presentation callback. Presentation projects only public fields, validates the exact envelope, serializes JSON and appends cookies to the local success response. The response remains private until the callback completes. A partial header write cannot contaminate the error response.

| Event                                                        | Result                       | Action                                                          |
| ------------------------------------------------------------ | ---------------------------- | --------------------------------------------------------------- |
| Bad credentials or stale insert                              | Generic login 401            | No confirmed issuance                                           |
| Provider fault or missing token                              | 503                          | Outcome unknown. Never guess a deletion target                  |
| Missing, revoked, inactive or expired session after issuance | Generic login 401            | Discard the exact new token                                     |
| Cookie, lookup or serialization failure after issuance       | 503                          | Discard the exact new token                                     |
| Discard failure                                              | Keep the original 401 or 503 | Add `compensation: "session_compensation"` to the request event |
| Validated success                                            | 200                          | Return the prepared response once                               |

Discard uses a D1 batch to delete and verify absence by the unique token. Concurrent removal counts as success. An ignored delete with a surviving row counts as a failure. Normal sign-in adds no compensation queries.

The provider insert, subsequent read and response delivery span independent operations. A process interruption, ambiguous provider failure, cleanup outage or network loss can leave a row until revocation or expiry. The Worker cannot confirm browser receipt or compensate after delivery. It never issues a credential on a handled failure. Keep the committed login timestamp and counter reset. Reversing those fields or rewriting audit history could undo later activity. Investigate by instance and request ID, monitor counts and expiry, and avoid automatic sign-in retries or bulk revocation.

## Failure handling

Adapters use [bounded categories](../apps/api/src/shared/failure.ts) independent of HTTP. The request boundary maps operational failures to `503 SERVICE_UNAVAILABLE` with the existing request ID. Expected errors retain their public status and code. The native login denial keeps its two fields and carries the ID only in the response header.

| Internal category        | First check                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| `configuration`          | DB binding, signing secret provisioning, HTTPS origin pair and request destination        |
| `database`               | D1 availability, applied migrations, admission counter, guarded edit or scheduled cleanup |
| `auth_provider`          | Native verification or sign-in call, including storage failures hidden by the adapter     |
| `session_issuance`       | Provider token, redirect and expected session cookie protocol                             |
| `session_lookup`         | Joined session and profile read, access version and persisted deadline                    |
| `session_revocation`     | Logout outcome and confirmation that the current record disappeared                       |
| `contract_serialization` | Persisted DTO shape, date conversion, serialization and response headers                  |
| `unexpected`             | Unclassified internal failure. Reproduce with fictional data before adding a category     |

Emit a single request event with request ID, instance, route template, method, duration, status and bounded failure fields. A failed discard raises the event severity even on a denial. Scheduled cleanup creates its own correlation ID. Account lockout emits a separate security event tied to the audit request. Never add URLs, bodies, cookies, headers, identity fields, SQL, parameters, credentials, secrets or exception objects. Keep diagnostic logs separate from the transactional audit trail.

## Security and growth review

- Server-side session reads require a signed cookie and the current profile version. Sign-in supplies only the trusted origin to the provider. No prior browser session participates in issuance. Keep host-only secure cookies, exact Manager origin checks and credentialed CORS. Verify sibling-domain isolation, cookie behavior and actual Cloudflare connecting IP handling in staging.
- D1 enforces lockout, recovery and deactivation through guarded writes and triggers. A queued edit checks the later of the Worker timestamp and D1 execution time as well as identity, role, active state, session ID and version. A denied write creates no edit audit. Role changes take effect on the next request. Keep critical authorization inside future writes as well as in middleware.
- Subject, email and token lookups use unique keys. Per-user revocation and expiry have indexes. The active-owner check and audit reconciliation merit query-plan review as data grows. Keep the single per-installation binding. Validate database identity and separate secrets before provisioning. Avoid speculative indexes or schema changes.
- Mount new feature routers at the app root. Reuse the protected administrative group and actor for private operations. Use separate route policies for storefront and webhook traffic. Catalog, hours, orders, payments, reporting, permissions and integrations can depend on public use cases without importing provider internals. Keep business-specific invariants in each feature. Revisit aliases only with a common resolver across Node scripts, Wrangler, TypeScript and Vitest.
- Keep relative imports and explicit factory ports. The sign-in use case needs snapshot capture and issuance. Session reading, current revocation, rate limiting and profile editing enter separately at composition. Operator provisioning and recovery each require only their own account operation. The [role tuple](../packages/access/roles.ts) drives the domain type, Zod and Drizzle metadata. A regression test checks the deployed SQL constraint in emulation. Role changes require a forward migration and compatible consumers.

## Policy proposals requiring approval

The six-character minimum, ten consecutive failures, manual recovery and fixed seven-day sessions remain in force. The native provider hashes a password even for an unknown email in the pinned version. Eligible wrong passwords also require a counter write. Generic responses reduce enumeration signals but cannot guarantee equal latency. Measure distributions on authorized staging traffic. Keep provider upgrade checks in the [login specification](../specifications/login/04-Architecture.md#sessions-and-better-auth).

| Priority | Risk and possible change                                                                                        | Trade-off and migration                                                                                                                                                       |
| -------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | Short passwords permit weak choices. Consider a higher minimum and compromised-password screening               | Coordinate provider, validation, scripts and guidance. Decide whether to grandfather existing credentials or require verified resets. Existing hashes cannot establish length |
| High     | A targeted lockout can disable the last owner. Consider graduated throttling and stronger recovery verification | Temporary locks would change the recovery model. Define duration, active-state and audit rules, migrate existing lock records and preserve administrative deactivation        |
| Medium   | Fixed IP windows allow boundary bursts, distributed attempts and shared-network contention                      | Evaluate edge controls with per-installation traffic. Stage rules in observation mode, assess false positives and retain the D1 counter until a replacement is approved       |
| Medium   | A stolen cookie can remain valid until expiry or revocation                                                     | Consider MFA or step-up controls for sensitive changes. Design enrollment, recovery and session transition before rollout                                                     |
