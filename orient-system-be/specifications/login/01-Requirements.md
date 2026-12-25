# 01 — Authentication requirements

**Version 0.3** · Initial backend · December 23, 2026

## Context

Orient System provides a common management system with independent single-tenant installations. Each customer has a dedicated Worker, D1 database, domain, and secrets. The Manager requires authentication. The public website operates independently of administrative sessions. Login, originally scheduled for a later phase, is the first backend feature.

## Functional requirements

| ID      | Requirement                                                                                                                                      | Status                                                                           |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| AUTH-01 | Authenticate with Better Auth.                                                                                                                   | Confirmed                                                                        |
| AUTH-02 | Allow login only by email and password. Do not accept a username or name.                                                                        | Confirmed                                                                        |
| AUTH-03 | Each session expires seven days (604800 s) after token creation without automatic renewal.                                                       | Confirmed                                                                        |
| AUTH-04 | Each login creates an independent session. Persist multiple concurrent valid sessions for the same account.                                      | Confirmed                                                                        |
| AUTH-05 | Logout revokes only the current server session and clears the client credential.                                                                 | Confirmed by the general documents                                               |
| AUTH-06 | Use an administrative script for manual password recovery without automated email. Resetting the password revokes all sessions.                  | Confirmed. Local recovery tested. Remote validation pending                      |
| AUTH-07 | Defer two-factor authentication.                                                                                                                 | Confirmed                                                                        |
| AUTH-08 | Protect administrative resources on the server, verify that the account is active, and prepare for incremental authorization.                    | Confirmed                                                                        |
| AUTH-09 | Retrieve the authenticated identity and session.                                                                                                 | Confirmed in the general contracts                                               |
| AUTH-10 | Deactivation prevents login and revokes all sessions. Reactivation cannot restore old sessions.                                                  | Confirmed. Revocation prevents restoration                                       |
| AUTH-11 | Return a specific error for a session known to have expired. The Manager must require a new login.                                               | Confirmed. The API contract details transport and detection                      |
| AUTH-12 | Manually create the first Owner with a reusable script and a server-generated ID as described in file 02.                                        | Confirmed                                                                        |
| AUTH-13 | Provide an endpoint to edit user data.                                                                                                           | Confirmed. Owner and Admin can edit name, role, and isActive. Email is immutable |
| AUTH-14 | Disable public registration.                                                                                                                     | Confirmed in the general documents                                               |
| AUTH-15 | Owner and Admin have equal permissions. Only enabling and disabling features will be exclusive to Owner in the future.                           | Confirmed                                                                        |
| AUTH-16 | Require at least 6 characters with no password composition rules.                                                                                | Confirmed. “Digits” means characters                                             |
| AUTH-17 | Lock the account on the tenth consecutive incorrect password, set isActive=false, and revoke all sessions. Only password recovery can unlock it. | Confirmed                                                                        |
| AUTH-18 | Deliver administrative scripts to create accounts and recover or reset passwords, including for locked accounts.                                 | Confirmed                                                                        |

## Workflows

### Login

1. The Manager sends `email` and `password` to Better Auth. The prototype should change the label from `Email or username` to `Email`. The sign-in screen remains deferred.
2. The backend validates credentials and checks for an active profile. Inactive accounts and accounts without a valid profile cannot obtain a usable session.
3. On success, persist an independent session in D1, record `lastLoginAt`, set the secure cookie and return the current profile and fixed expiration in the same response.
4. On authentication denial, respond with a generic 401 without exposing account status or issuing a cookie. Return 503 for operational failures. After confirmed issuance, attempt [targeted compensation](../../documents/003-session-delivery.md) if the result cannot be delivered. Count incorrect passwords for active accounts according to the policy below. Apply additional rate limiting to prevent abuse.

### Existing sessions and expiration

When the Manager opens, query the backend for the session. Each protected route validates the session, expiration, and active account status. Normal requests never extend the lifetime. A later login, even on another device, neither replaces nor extends previous sessions.

Return HTTP 401 with `SESSION_EXPIRED` when the server can identify a presented credential as expired. Return 401 `UNAUTHENTICATED` if the cookie is absent (including when the browser has discarded it) or the credential is invalid or revoked and expiration cannot be established safely. Both responses require a new login in the future Manager. An authorization error (403) does not automatically end a valid session. The backend returns a structured error for the frontend to handle and never redirects to the login screen over HTTP.

### Logout

Revoke the session used for the request and clear its cookie. Other devices stay signed in. This delivery excludes a global logout button or endpoint for users. Deactivation and password reset must revoke all sessions.

### Login lockout

- Start a persistent counter at zero for each account. Share it across devices and IP addresses and preserve it across restarts. Count only consecutive incorrect passwords for active accounts. Normalize the email before looking up the account. Successful login resets the counter. Requests rejected before password verification (invalid JSON, rate limiting, infrastructure failure) do not count. An unknown email creates neither an account nor a user counter.
- The account remains active through failures one to nine. On the tenth, set `isActive=false`, record the lock reason, and revoke all sessions. Issue no valid session. Subsequent attempts, even with the correct password, cannot unlock the account. There is no timed unlock.
- Lockout applies to every role, including the last Owner. The protected recovery script must work without an active administrative session. Prevent enumeration by returning the same generic login message for an incorrect password and for unknown, locked, or deactivated accounts. Apply source IP rate limiting in addition to the per-account counter.
- An attacker could exploit lockout to interrupt another person's access. Maintain abuse controls, auditing, and an available recovery procedure. The project lead's ten-failure rule still applies.

### Manual recovery and deactivation

Deliver two reusable scripts, one for account creation (`owner`, `admin`, or `user`) and one for password recovery or reset. An authorized operator verifies identity outside the system. Accept the new password through protected input using a credential mechanism supported by Better Auth. Never retrieve the old password, write plaintext passwords, manipulate hashes manually, or expose a public reset. Require at least six characters with no composition rules. Automated email and MFA are out of scope.

A successful reset revokes all sessions and clears the counter. If failed attempts locked the account, it also removes the lock and restores `isActive=true`. Resetting an administratively deactivated account leaves it inactive. Owner and Admin can reactivate it through administrative editing unless failed attempts locked it. A PATCH to `isActive` must never bypass recovery for a locked account. Reactivation never restores old tokens. Users must log in again after revocation.

Administrative deactivation prevents login and revokes all sessions. Keep the existing safeguard against intentional deactivation or role changes that would remove the last active Owner. Automatic lockout is a mandatory exception. The script can recover the last Owner without prior login. Never disable automatic lockout to preserve the last Owner.

### My account and user editing

All roles can retrieve their own identity and edit their own `name` through a dedicated endpoint. Owner and Admin can edit `name`, `role`, and `isActive` on any account, including their own, peers' accounts, and accounts with the other administrative role. The same security rules apply. The role must be an enum member. Changes take effect on the next request. A `user` cannot edit other accounts or elevate their own role.

Email is immutable after creation. “All fields” refers to business fields. The server controls `id`, `authSubject`, `lastLoginAt`, `createdAt`, `updatedAt`, the counter, and technical lock state. Change passwords only through the recovery script, never through a generic PATCH. Defer listing, API registration, and the full dashboard.

## Roles and authorization

| Stored and API value | Responsibility                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| `owner`              | Same permissions as Admin in this phase. Only Owner will enable or disable features in the future.      |
| `admin`              | Same permissions as Owner in this phase, including editing other users and roles.                       |
| `user`               | Retrieve the current session and edit their own name. Future features will restrict operational access. |

The latest decision supersedes earlier Admin restrictions in the general documents, including restrictions on managing peers or Owners and Owner-only permissions. Do not introduce additional distinctions between Owner and Admin. The last Owner safeguard applies equally to both roles. Grants and flags are out of scope. The only confirmed future difference is Owner-exclusive control over enabling and disabling features.

Authentication establishes identity. Authorization determines allowed operations. The server must validate roles and active status against current data without trusting the client. Preserve the authorization policy interface.

## Outside the initial scope

Public registration, social providers, listing and creation via UI or API, full user management, email changes, automated recovery, MFA, permission and flag management, and frontend implementation are excluded. Scripts, administrative role changes via PATCH, profile editing, lockout, and recovery are included.

**Sources** include [Functionalities.md](../../../specifications/all/Functionalities.md) §1 and §1.1, [Product.md](../../../specifications/all/Product.md) §§4–5, [API.md](../../../specifications/all/API.md) §§1.2 and 3, and the December 23, 2026 annotations in the previous file 01 and review message.
