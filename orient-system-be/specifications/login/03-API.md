# 03 — Authentication contract

**Version 0.3** · API v1 · Generate the [OpenAPI 3.1 contract](../../packages/contracts/openapi.ts) with `pnpm --silent openapi` from `orient-system-be`.

## Conventions

Follow the general [API.md](../../../specifications/all/API.md) v0.4 conventions for HTTPS, UTF-8 JSON, camelCase, UUIDs, and RFC 3339 UTC timestamps. The example base URL is `https://api.orientfood.com.py`. Expose only the two listed Better Auth operations under `/api/auth/*` outside `/api/v1` and application endpoints under `/api/v1/admin/*`. Do not implement a parallel password login system or duplicate native endpoints. Use opaque, host-only session cookies with HttpOnly, Secure, and SameSite=Lax. The Manager uses `credentials: include`. Apply a CORS allowlist and Origin/CSRF protection for mutations. Omit tenantId.

## First increment operations

| ID     | Method and route                 | Access                                        | Input and response                                                                           |
| ------ | -------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------- |
| API-01 | POST `/api/auth/sign-in/email`   | Public, rate limited                          | `{email,password}` returns `{redirect: false, data: SessionDTO}` and Set-Cookie              |
| API-02 | GET `/api/v1/admin/session`      | Valid session                                 | `200` envelope with authenticated identity                                                   |
| API-03 | POST `/api/auth/sign-out`        | Current session                               | No body required. Returns `{"success":true}` and clears the cookie after verified revocation |
| API-04 | Protected application routes     | Valid session and authorization               | Result or structured error                                                                   |
| API-05 | PATCH `/api/v1/admin/users/me`   | Valid session, all roles                      | `{name}` returns `200` with the updated UserDTO                                              |
| API-06 | PATCH `/api/v1/admin/users/{id}` | `owner` or `admin` with identical permissions | `{name?,role?,isActive?}` returns `200` with the updated UserDTO                             |

Use `credentials: "include"`. Send the exact configured Manager Origin on POST, PATCH, PUT, DELETE and OPTIONS. GET accepts an absent Origin and rejects other origins. Credentialed preflight permits GET, POST, PATCH, PUT, DELETE and Content-Type. No new login endpoints are implied. Send application/json for sign-in and edits. Logout ignores the body. The limit is 8192 bytes. Responses include X-Request-Id, Cache-Control: no-store and X-Content-Type-Options: nosniff. Credentialed CORS exposes `X-Request-Id` and, when present, `Retry-After` to the Manager.

The host-only `__Secure-better-auth.session_token` cookie uses Secure, HttpOnly, SameSite=Lax and Path=/. Login sets Max-Age=604800 and logout sets Max-Age=0. No token or technical identity is returned in JSON.

API-06 restores the general administrative PATCH and includes role changes. Owner and Admin have identical authority, including editing peers and Owners, subject to security invariants. API-05 remains available for editing one's own name. Exclude listing, API user creation, and grant endpoints. Protected scripts handle creation and recovery without public routes.

## Login

```http
POST /api/auth/sign-in/email
Content-Type: application/json

{"email":"user@example.com","password":"<password>"}
```

On success, use the [sign-in response](../../documents/API-Contract.md#sign-in) directly. Its `data` matches the session lookup below and includes the persisted domain profile and the new session's expiration. Keep `redirect: false` for existing clients. Use `GET /api/v1/admin/session` on startup or to revalidate access.

Invalid credentials, missing or inactive profiles, locked accounts and stale login attempts return 401 `{"code":"INVALID_EMAIL_OR_PASSWORD","message":"Invalid email or password"}` without setting a cookie. Reject extra fields including `username`, `role` and `isActive`.

A revoked, inactive or expired session found during issuance gives the same generic 401. Infrastructure or serialization failures return 503 `SERVICE_UNAVAILABLE`. Neither response sets the new cookie. [Compensation](../../documents/003-session-delivery.md) is limited to a confirmed issuance.

Count consecutive incorrect passwords per active account. On the tenth failure, lock the account (isActive=false), record the lock, and revoke all sessions. A correct login resets the counter on an active account. A locked account requires a scripted reset. Public errors must hide the counter and account status. Each source IP has 20 sign-in attempts per UTC minute, including malformed JSON. The next request receives 429 and Retry-After in seconds. Rate limiting is independent of account lockout.

The Manager must never persist authentication tokens in JavaScript storage.

## Session lookup

```ts
type UserRole = "owner" | "admin" | "user";
type UserDTO = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
};
type SessionDTO = {
  user: UserDTO;
  expiresAt: string;
};
```

The fixed expiration is returned as `expiresAt`. The response omits permissions, feature flags, credential material and internal identifiers.

```json
{
  "data": {
    "user": {
      "id": "dc341a56-2e47-4f2c-b118-08bbd59bb501",
      "name": "Ana Martínez",
      "email": "ana@example.com",
      "role": "admin",
      "isActive": true,
      "lastLoginAt": "2026-12-23T15:00:00Z",
      "createdAt": "2026-12-22T15:00:00Z",
      "updatedAt": "2026-12-23T15:00:00Z"
    },
    "expiresAt": "2026-12-30T15:00:00Z"
  }
}
```

This example uses fictional data. Session lookup does not renew expiration. Send `Cache-Control: no-store` for private session and profile responses.

## User editing

All roles can PATCH `/api/v1/admin/users/me` with `{ "name": "Ana Martínez" }`. Only Owner and Admin can PATCH `/api/v1/admin/users/{id}` with `{ "name": "Ana Martínez", "role": "admin", "isActive": true }`, including for administrative accounts and their own. Fields are optional, but at least one is required. Both return `200 {"data": UserDTO}`. Validate the enum, types, name, target, and authorization. Reject extra fields, empty payloads, and email even when unchanged. Preserve omitted fields.

Reject `email`, `password`, `id`, `authSubject`, `lastLoginAt`, `createdAt`, `updatedAt`, `failedLoginAttempts`, and `lockedAt`. The /me route rejects role and isActive. Password changes require the script. Apply role changes on the next request without relying on stale claims. Revoke all sessions before reporting successful deactivation.

Administratively deactivated accounts may be reactivated. Accounts locked by failed attempts require password recovery. Reject reactivation by PATCH with the administrative error 409 `ACCOUNT_LOCKED`. Reactivation never restores previous tokens. Prevent intentional removal of the last active Owner by deactivation or role change while allowing automatic lockout. Log critical actions without secrets.

## Administrative operations outside the public API

- The creation script takes name, email, role, and a password through protected input. Set `isActive=true`, generate an ID, require at least six characters, and reject duplicates without overwriting.
- The recovery script identifies the account by immutable email, accepts a new password of at least six characters, revokes all sessions, resets the counter, and unlocks accounts locked by failed attempts. Preserve administrative deactivation when there is no lockout. No Owner or Admin session is required.

Reuse access use cases and Better Auth mechanisms in both scripts. File 04 describes execution and safeguards.

## Application resource errors

Use the general [API.md](../../../specifications/all/API.md) envelope with a stable code and a server-generated `requestId`. The example messages appear in English here. Only the generic login denial above uses a separate error shape. The client must map errors without relying on message text.

| HTTP | Code                     | Condition                                                                                      |
| ---- | ------------------------ | ---------------------------------------------------------------------------------------------- |
| 401  | `SESSION_EXPIRED`        | Presented credential is known to have expired                                                  |
| 401  | `UNAUTHENTICATED`        | Missing, invalid, or revoked session, deactivated account, or missing profile                  |
| 403  | `FORBIDDEN`              | Valid session without permission for the action or target                                      |
| 403  | `CSRF_INVALID`           | Origin or CSRF verification failed                                                             |
| 400  | `INVALID_JSON`           | Malformed JSON                                                                                 |
| 422  | `VALIDATION_ERROR`       | Invalid or unknown fields, or empty payload                                                    |
| 404  | `NOT_FOUND`              | Target missing in an authorized operation                                                      |
| 409  | `LAST_OWNER`             | Intentional administrative change would remove the last active Owner                           |
| 409  | `ACCOUNT_LOCKED`         | Administrative attempt to reactivate a locked account without a reset (never for public login) |
| 413  | `FILE_TOO_LARGE`         | Request exceeds 8192 bytes                                                                     |
| 415  | `UNSUPPORTED_MEDIA_TYPE` | Expected JSON                                                                                  |
| 429  | `RATE_LIMITED`           | Attempt limit reached. Include Retry-After when possible                                       |
| 503  | `SERVICE_UNAVAILABLE`    | Internal failure or service unavailable                                                        |

A protected request with a recognized expired session returns the following response.

```http
HTTP/1.1 401 Unauthorized
Content-Type: application/json
Cache-Control: no-store
```

```json
{
  "error": {
    "code": "SESSION_EXPIRED",
    "message": "Your session has expired. Sign in again.",
    "requestId": "33af96ee-49b1-42d4-88d7-f07e5e42465c"
  }
}
```

### Future Manager behavior

- On `SESSION_EXPIRED`, clear authenticated state, show an expiration message, and navigate to login.
- On `UNAUTHENTICATED`, clear authenticated state and navigate to login without claiming expiration.
- On `FORBIDDEN`, display a permission error and keep the valid session.
- On a network failure or 5xx, display a recoverable error without assuming logout.

**Technical limitation** — Once the browser discards an expired cookie, the request contains no token. The backend cannot distinguish that request from an anonymous one or infer the expiration of an unknown token. Use `UNAUTHENTICATED` in both cases. A presented, recognizable expired token requires `SESSION_EXPIRED`. The guard must preserve this distinction without accepting expired tokens, as described in the proof of concept in file 04. Never extend a session to obtain this code. Both 401 responses allow the Manager to require a new login.

**Sources** include general [API.md](../../../specifications/all/API.md) §§1, 1.2, 1.3, and 3, [Models.md](../../../specifications/all/Models.md) §7, and the December 23, 2026 review notes.
