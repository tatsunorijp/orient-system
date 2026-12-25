# 05 — Acceptance criteria and open decisions

**Version 0.3** · Implementation checklist · Local coverage below. Remote acceptance remains pending.

## Acceptance criteria

| ID    | Scenario                                                                                            | Expected result                                                                                                                                              |
| ----- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AC-01 | Active account, correct email and password                                                          | Set a secure cookie and return `redirect: false` with the same `data` as session lookup, including updated lastLoginAt and the new session's expiry          |
| AC-02 | Attempt login by username or name                                                                   | Rejected. Only email identifies the account                                                                                                                  |
| AC-03 | Incorrect password or unknown account                                                               | Generic login error. No new valid session                                                                                                                    |
| AC-04 | Inactive account or missing valid profile                                                           | Login and protected access denied                                                                                                                            |
| AC-05 | Valid session                                                                                       | Correct UserDTO and expiresAt returned without internal fields                                                                                               |
| AC-06 | Recognized token presented at or after expiration                                                   | 401 `SESSION_EXPIRED`. No protected resource accessible                                                                                                      |
| AC-07 | Log out of session A while B is active                                                              | Server revokes A and clears its cookie. B remains valid                                                                                                      |
| AC-08 | Missing session, invalid or revoked token, or discarded cookie                                      | 401 `UNAUTHENTICATED`. No protected action                                                                                                                   |
| AC-09 | Send a session from installation A to B                                                             | Access denied even for users with the same email                                                                                                             |
| AC-10 | Retrieve or edit identity                                                                           | No exposure of authSubject, hashes, credentials, or other sessions' tokens                                                                                   |
| AC-11 | First nine consecutive incorrect passwords on an active account                                     | Persistent counter increments. Account remains active. Generic error prevents enumeration                                                                    |
| AC-12 | Log in on another device                                                                            | Independent token. Both sessions persist and remain valid with individual deadlines                                                                          |
| AC-13 | Reuse a session over seven days                                                                     | expiresAt remains fixed without automatic refresh. Valid immediately before the deadline, invalid at now >= expiresAt                                        |
| AC-14 | Deactivate an account with multiple sessions                                                        | All revoked. New login denied. Reactivation cannot restore tokens                                                                                            |
| AC-15 | Reset the password for an account with multiple sessions                                            | All revoked, old password rejected, counter cleared, new credential handled securely                                                                         |
| AC-16 | Create an Owner manually                                                                            | Automatic UUID, linked identity and profile, role owner, isActive true, zero counter, lockedAt and lastLoginAt initially null. No secrets in version control |
| AC-17 | Repeat provisioning                                                                                 | No duplicate account or overwrite of the existing password, role, or profile                                                                                 |
| AC-18 | Edit own name with a valid session                                                                  | 200 with updated UserDTO. Identity source synchronized. Expiration unchanged                                                                                 |
| AC-19 | Attempt to edit role, email, isActive, or timestamps via /me                                        | Payload rejected without state changes                                                                                                                       |
| AC-20 | Owner or Admin edits another account's name, role, or isActive, including administrative accounts   | Equal authorization. Role changes take effect on the next request. Deactivation revokes all target sessions                                                  |
| AC-21 | User edits another account                                                                          | 403 `FORBIDDEN` without mutation                                                                                                                             |
| AC-22 | Intentionally deactivate or change the role of the last active Owner, including concurrent requests | 409 `LAST_OWNER`. AC-38 covers the automatic lockout exception                                                                                               |
| AC-23 | Invalid origin or CSRF check on a mutation                                                          | Rejected without data changes                                                                                                                                |
| AC-24 | Attempt public registration, public reset, or bypass through native routes                          | Unavailable or denied. No unauthorized user or session                                                                                                       |
| AC-25 | Reset or deactivate during login                                                                    | No old or unauthorized session survives. Partial failure never reports success                                                                               |
| AC-26 | Valid session without permission                                                                    | 403 distinct from expiration. Session remains valid                                                                                                          |
| AC-27 | Database or infrastructure error during validation                                                  | Deny access with 503. Never misreport expiration                                                                                                             |
| AC-28 | Inspect logs and private responses                                                                  | No secrets, inappropriate caching, stack traces, or internal details                                                                                         |
| AC-29 | Create or reset a five-character password                                                           | Reject without creating an account or changing credentials                                                                                                   |
| AC-30 | Create or reset with exactly six characters, including all digits or all letters                    | Success with no composition requirement. Better Auth handles hashing                                                                                         |
| AC-31 | Tenth consecutive incorrect password, including across devices                                      | isActive=false, lockedAt recorded, counter 10, all sessions revoked, no new session                                                                          |
| AC-32 | Locked account attempts correct login or waits                                                      | Login denied with generic error. No timed unlock                                                                                                             |
| AC-33 | Correct login after 1–9 failures                                                                    | Counter returns to zero. The next failure counts as the first                                                                                                |
| AC-34 | Concurrent failures, including the ninth and tenth                                                  | No lost increments. Lockout takes effect with no usable sessions afterward                                                                                   |
| AC-35 | Recover a locked account's password through the script                                              | isActive=true, lockedAt=null, zero counter, all old sessions invalid, new password accepted                                                                  |
| AC-36 | Owner or Admin attempts to reactivate a locked account via PATCH                                    | 409 `ACCOUNT_LOCKED`. Account remains locked until password recovery                                                                                         |
| AC-37 | Reset an administratively deactivated account                                                       | Password changed and sessions revoked. Account stays inactive until administrative reactivation (proposed)                                                   |
| AC-38 | Last Owner reaches ten failures                                                                     | Lockout takes effect. Protected script recovers the account without administrative login                                                                     |
| AC-39 | Owner or Admin tries to change email or technical fields                                            | 422 even if the email matches the current address. No native bypass                                                                                          |
| AC-40 | Run creation script with owner, admin, or user and a unique email                                   | Linked profile and identity, automatic UUID, active account, no public registration                                                                          |
| AC-41 | Compare Owner and Admin policies for this phase                                                     | Equal permissions and restrictions, including editing peers and changing roles                                                                               |
| AC-42 | Malformed JSON, infrastructure failure, unknown email, or rate limit before password validation     | No counter increment, user creation, or indication that the account exists                                                                                   |
| AC-43 | Restart the Worker or switch origin after failures                                                  | D1 preserves the count per account across IP, session, and restart changes                                                                                   |
| AC-44 | Script targets the wrong instance or environment or fails mid-operation                             | Stops with an error. No false success, password leak, or unauthorized access                                                                                 |
| AC-45 | Lockout or reset overlaps a correct login or a failure with an old credential                       | Consistent order per account. No old token survives. Stale failures cannot reactivate the account or affect post-reset state                                 |
| AC-46 | Reactivate an account deactivated only by Owner or Admin                                            | Allowed under administrative policy. Old sessions stay invalid                                                                                               |
| AC-47 | Script tries to create a duplicate email with different capitalization                              | Normalization detects and rejects the duplicate without overwriting password, profile, or role                                                               |
| AC-48 | Post-issuance lookup, validation or cookie preparation fails                                        | Withhold credentials, compensate only the new session and preserve the original error even if cleanup fails                                                  |

## Test strategy

- Unit tests cover application rules, expiration with a controlled clock, edit validation, role policies, and last Owner protection.
- Realistic Workers/D1 HTTP integration tests cover migrations, native login, concurrent sessions, revocation, manual reset, concurrency, profile consistency, recognized expiration, missing cookies, and isolation.
- Contract tests cover application Zod/OpenAPI schemas. Verify the pinned Better Auth protocol, cookies, and native codes. Check envelopes and DTOs for secrets.
- Security tests cover CSRF/CORS, mass assignment, IDOR, login rate limits per source IP, per-account lockout and concurrency, disabled native endpoints, inactive account bypass attempts, and session caching.
- Avoid waiting seven days by injecting a clock into application rules or using controlled session fixtures in an isolated database consistent with library behavior. Use two test databases with separate secrets. Never use real Owner credentials. Defer Manager E2E tests to a later increment.

## Confirmed decisions

| Topic                               | Outcome                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Login identifier                    | Email only. No username                                                                                                                    |
| Role                                | Lowercase `owner`, `admin`, `user`                                                                                                         |
| Expiration                          | Absolute, 604800 seconds from token creation                                                                                               |
| Refresh                             | No automatic renewal                                                                                                                       |
| Concurrent sessions                 | Allowed, independent, and persisted                                                                                                        |
| Logout                              | Current session only                                                                                                                       |
| Deactivation or reset               | Revokes all user sessions                                                                                                                  |
| Initial Owner                       | Manual provisioning from private operator instructions                                                                                     |
| Application API expiration          | 401 `SESSION_EXPIRED` when recognized, otherwise 401 `UNAUTHENTICATED`                                                                     |
| User editing                        | Owner and Admin can edit name, role, and isActive. Everyone can edit their own name. Email is immutable and technical fields are read-only |
| Administrative roles                | Equal permissions. Only Owner will enable or disable features in the future                                                                |
| Password                            | Minimum six characters, no composition rules (interpretation of “six digits”)                                                              |
| Lockout                             | Ten consecutive failures per account set isActive=false and revoke all sessions. Unlock through password recovery                          |
| Scripts                             | Account creation and recovery/reset required. Authorized operators need no prior login                                                     |
| MFA, email, and public registration | Defer MFA and automated email. Disable public registration                                                                                 |

## Local verification map

See [coverage scope and thresholds](../../documents/testing.md). Run `pnpm check` in [the backend](../../README.md). The following map identifies related automated checks. It does not certify remote operations.

| Test file under `tests/`                                   | Acceptance criteria                                                                                                    |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [access.test.ts](../../tests/access.test.ts)               | AC-13, 19, 21, 29–30, 41, 44. Domain deadline, edit policy, schemas and target selection                               |
| [sessions.test.ts](../../tests/sessions.test.ts)           | AC-01, 03–08, 10, 12–13, 16–18, 23, 28, 47. Cookies, replay, expiration and independent sessions                       |
| [authorization.test.ts](../../tests/authorization.test.ts) | AC-09, 14, 19–22, 25–26, 37–41, 46. Two installations, stale actors, competing owner edits and recovery                |
| [concurrency.test.ts](../../tests/concurrency.test.ts)     | AC-11, 15, 25, 27–36, 42–45. Credential races, lockout, audit rollback, persisted counters and D1 guards               |
| [http.test.ts](../../tests/http.test.ts)                   | AC-02–03, 23–25, 27–28, 42. Origin checks, limits, native route exclusions and stale denial                            |
| [contract.test.ts](../../tests/contract.test.ts)           | AC-01, 03, 05, 07–08, 10, 18–20, 28. Generated schemas against Worker responses                                        |
| [issuance.test.ts](../../tests/issuance.test.ts)           | AC-01, 03, 25, 27–28, 48. Scoped compensation, response preparation, classification, redaction and request correlation |

## Validation still needed

Local checks cover pinned library behavior, isolated migrations, script operations and independent authentication contexts. Test actual Worker restarts, remote D1 configuration and recovery, interactive operator safeguards, scheduled execution, browser cookies across real domains, credential delivery and CPU limits in authorized staging. Review rate limits under shared IPs, monitoring, reconciliation and audit retention. Short passwords and targeted account lockout remain accepted product risks. No live deployment is implied.

## Definition of Done

- Compare the general documents with the annotations and acknowledge discrepancies in the roadmap, enum, and permissions. Review proposed APIs, fields, and authorization before finalizing the contract.
- Complete the technical proof of concept and make migrations reproducible per installation. Keep secrets and personal data from real seeds out of public repositories.
- Securely implement login, fixed expiration, multiple sessions, logout, the guard, name/role/isActive editing, deactivation, persistent lockout, and creation and recovery scripts.
- Distinguish session errors according to the contract, test a recognized expired token, and document missing-cookie limitations.
- Run and pass every applicable criterion. Deny anonymous administrative access and prevent bypasses through native routes or inactive accounts.
- Validate secure initial provisioning, concurrent revocation, equal Owner and Admin permissions, protection against intentional removal of the last Owner, and recovery of a locked last Owner. Dependency failures must deny access.
- This increment can finish without the frontend, full dashboard, grants, flags, MFA, or automated email.
