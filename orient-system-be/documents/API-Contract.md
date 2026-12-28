# Manager API contract

This reference covers all HTTP operations currently exposed by the backend. Start with [browser requests](#browser-requests) for connection settings and [errors](#errors) for the complete status and code map.

| Operation                           | Method and path                        | Session required | Allowed roles            | Success response                                     |
| ----------------------------------- | -------------------------------------- | ---------------- | ------------------------ | ---------------------------------------------------- |
| [Sign in](#sign-in)                 | `POST /api/auth/sign-in/email`         | No               | Any active account       | `{ redirect: false, data: SessionDTO }` and a cookie |
| [Read session](#read-session)       | `GET /api/v1/admin/session`            | Yes              | `owner`, `admin`, `user` | `{ data: SessionDTO }`                               |
| [Edit own name](#edit-own-name)     | `PATCH /api/v1/admin/users/me`         | Yes              | `owner`, `admin`, `user` | `{ data: UserDTO }`                                  |
| [Edit user](#edit-user)             | `PATCH /api/v1/admin/users/{id}`       | Yes              | `owner`, `admin`         | `{ data: UserDTO }`                                  |
| [Sign out](#sign-out)               | `POST /api/auth/sign-out`              | Yes              | `owner`, `admin`, `user` | `{"success":true}` and cookie removal                |
| [List categories](#list-categories) | `GET /api/v1/admin/categories`         | Yes              | `owner`, `admin`, `user` | 200 `{ data: CategoryDTO[], pagination }`            |
| [Read category](#read-category)     | `GET /api/v1/admin/categories/{id}`    | Yes              | `owner`, `admin`, `user` | 200 `{ data: CategoryDTO }`                          |
| [Create category](#create-category) | `POST /api/v1/admin/categories`        | Yes              | `owner`, `admin`         | 201 `{ data: CategoryDTO }`                          |
| [Edit category](#edit-category)     | `PATCH /api/v1/admin/categories/{id}`  | Yes              | `owner`, `admin`         | 200 `{ data: CategoryDTO }`                          |
| [Delete category](#delete-category) | `DELETE /api/v1/admin/categories/{id}` | Yes              | `owner`, `admin`         | 204, empty                                           |

Only category list and deletion take query parameters. There are no HTTP endpoints for listing users, registration, password changes, recovery or session refresh. Account creation and recovery require an operator.

## Browser requests

- Append the full path above to the installation's `apiBaseUrl`. Locally, the Manager runs at `https://localhost:5173` and the API at `https://localhost:8787`. Keep the two HTTPS origins on the same site. The installation determines the restaurant. Omit `tenantId`.
- Set `credentials: "include"` on **every** fetch, including sign-in. The browser manages the host-only `__Secure-better-auth.session_token` cookie (`Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`). Never store credentials or session tokens in JavaScript storage. No bearer token is needed.
- The browser supplies `Origin`. For non-browser clients, send the exact configured Manager origin on `POST`, `PATCH`, `PUT`, `DELETE` and `OPTIONS`. On `GET`, it may be absent but must match if present. An allowed CORS preflight returns `204`. The default permits `GET`, `POST`, `PATCH`, `PUT`, `DELETE` and `Content-Type`. Only a category mutation preflight for the matching method and path allows `Idempotency-Key` alongside `Content-Type` and advertises just that method. The routing table above still defines which operations exist. A permitted preflight grants no authorization.
- Send UTF-8 JSON with `Content-Type: application/json` for sign-in, both profile edits, category creation and category edits. The body limit is **8192 bytes**. Send only the documented fields. Unknown keys, wrong types and unexpected `null` values fail validation. Only a category description can be explicitly null in these requests.
- Responses include `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and a server-generated UUID in `X-Request-Id`. The API also sets `Content-Security-Policy`, `Referrer-Policy` and `Permissions-Policy`, plus `Strict-Transport-Security` on non-local HTTPS responses. The Manager can read `X-Request-Id` and, when present, `Retry-After` across origins.

**Sign-in takes one request.** Use the returned `data.user` and `data.expiresAt` immediately. [Read the session](#read-session) when reopening the Manager, reloading a page or rechecking access. This example uses the Manager [sign-in decoder](../../orient-system-management/src/features/auth/api/session.ts) and extracts the error code on failure. Use the configured transport in the application.

```ts
async function signIn(
  apiBaseUrl: string,
  email: string,
  password: string,
): Promise<SessionDTO> {
  const response = await fetch(`${apiBaseUrl}/api/auth/sign-in/email`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error?.code ?? body.code);
  const session = decodeSignIn(body);
  if (!session) throw new Error("Invalid sign-in response");
  return session;
}
```

## Response types

The following Access response fields are always present. Times are RFC 3339 strings in UTC with a trailing `Z`. Only `lastLoginAt` can be `null`, for a user who has never signed in.

```ts
type UserRole = "owner" | "admin" | "user";

type UserDTO = {
  id: string; // Profile UUID used in the user path
  name: string;
  email: string; // Immutable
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

## Sign in

`POST /api/auth/sign-in/email` · `signInEmail` · No session required. All roles can sign in with an active account.

| JSON field | Required | Type and validation                                                                                                                             |
| ---------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `email`    | Yes      | String. The API trims and lowercases it, then checks the email format and a maximum length of 254 characters.                                   |
| `password` | Yes      | String, 1–128 UTF-16 code units at sign-in. Send it unchanged, including whitespace. The six-character minimum applies when setting a password. |

```json
{ "email": "alex@example.com", "password": "<password>" }
```

**200** sets the HttpOnly session cookie with `Max-Age=604800`. The response keeps `redirect: false` and includes the same `data` object as [Read session](#read-session). Each sign-in creates an independent session. The token and internal session ID stay out of the JSON.

```json
{
  "redirect": false,
  "data": {
    "user": {
      "id": "dc341a56-2e47-4f2c-b118-08bbd59bb501",
      "name": "Alex Rivera",
      "email": "alex@example.com",
      "role": "admin",
      "isActive": true,
      "lastLoginAt": "2026-12-23T15:00:00.000Z",
      "createdAt": "2026-12-22T12:00:00.000Z",
      "updatedAt": "2026-12-23T15:00:00.000Z"
    },
    "expiresAt": "2026-12-30T15:00:00.000Z"
  }
}
```

**401** is the only error with a top-level `code`. It sets no cookie. Use one generic message for wrong credentials, unknown accounts, missing profiles, inactive or locked accounts and credentials invalidated during sign-in.

```json
{ "code": "INVALID_EMAIL_OR_PASSWORD", "message": "Invalid email or password" }
```

**503** uses the application error envelope and sets no session cookie. The server attempts to discard only the newly confirmed session if lookup or response preparation fails. Earlier sessions remain independent. Preserve the request ID and avoid assuming whether an earlier session is still valid. See [session delivery](003-session-delivery.md).

Two independent limits apply. Avoid automatic sign-in retries.

- **Per IP** — Up to 20 attempts per UTC minute, including malformed JSON. Further attempts return `429 RATE_LIMITED`. Wait the number of seconds in `Retry-After` (1–60) before allowing another attempt.
- **Per active account** — Ten consecutive incorrect passwords lock the account and revoke all its sessions, even for the last owner. A successful sign-in resets the counter. Malformed and rate-limited requests do not increment it. A lock persists until operator recovery. Sign-in never reveals the counter or returns `ACCOUNT_LOCKED`.

## Read session

`GET /api/v1/admin/session` · `getSession` · Requires a valid session for `owner`, `admin` or `user`. Send no body.

**200** returns `{ data: SessionDTO }`. Use `data.user.role` for role-based UI and `data.expiresAt` for this session's deadline. Another sign-in can change `lastLoginAt` independently.

```json
{
  "data": {
    "user": {
      "id": "dc341a56-2e47-4f2c-b118-08bbd59bb501",
      "name": "Alex Rivera",
      "email": "alex@example.com",
      "role": "admin",
      "isActive": true,
      "lastLoginAt": "2026-12-23T15:00:00.000Z",
      "createdAt": "2026-12-22T12:00:00.000Z",
      "updatedAt": "2026-12-23T15:00:00.000Z"
    },
    "expiresAt": "2026-12-30T15:00:00.000Z"
  }
}
```

The session expires exactly seven days after sign-in. Reading it or editing a profile never extends it. At or after the deadline, a recognized expired cookie yields `401 SESSION_EXPIRED`. If the browser has already discarded it or the server has removed the record, expect `401 UNAUTHENTICATED`. Both require a new sign-in.

## Edit own name

`PATCH /api/v1/admin/users/me` · `editMyName` · Requires a valid session for `owner`, `admin` or `user`. The session identifies the target.

The only accepted JSON field is **`name`** (required string). After trimming, it must contain 1–120 UTF-16 code units and no control characters. A blank name or any extra field, including `role`, `isActive` or an unchanged `email`, returns `422 VALIDATION_ERROR` for every role.

```json
{ "name": "Alex Silva" }
```

**200** returns the complete updated profile in `data`. Replace the current session's `user` with this value and keep its `expiresAt`.

```json
{
  "data": {
    "id": "dc341a56-2e47-4f2c-b118-08bbd59bb501",
    "name": "Alex Silva",
    "email": "alex@example.com",
    "role": "admin",
    "isActive": true,
    "lastLoginAt": "2026-12-23T15:00:00.000Z",
    "createdAt": "2026-12-22T12:00:00.000Z",
    "updatedAt": "2026-12-23T15:05:00.000Z"
  }
}
```

## Edit user

`PATCH /api/v1/admin/users/{id}` · `editUser` · Requires a valid `owner` or `admin` session. Both roles can edit themselves, peers and owners. A `user` receives `403 FORBIDDEN` even for their own UUID. Use [Edit own name](#edit-own-name) instead.

Replace **`{id}`** with the target's `UserDTO.id` (required UUID). For example, `PATCH /api/v1/admin/users/ab799e42-edac-40ae-80f8-92328988a24c`. Authorization runs before ID and body validation. An invalid UUID returns `422 VALIDATION_ERROR`. A valid UUID with no matching profile returns `404 NOT_FOUND` for an otherwise valid request.

Send **at least one** of these JSON fields. Omitted fields retain their values. Sending `{}` or a full `UserDTO` returns `422 VALIDATION_ERROR`.

| JSON field | Required | Type and validation                                                         |
| ---------- | -------- | --------------------------------------------------------------------------- |
| `name`     | Optional | String, 1–120 UTF-16 code units after trimming, with no control characters. |
| `role`     | Optional | Exactly `"owner"`, `"admin"` or `"user"` in lowercase.                      |
| `isActive` | Optional | Boolean `true` or `false`. Strings and numbers are invalid.                 |

```json
{ "role": "admin", "isActive": true }
```

**200** returns the complete updated **target** in `data`. Update the signed-in user's state only when the IDs match.

```json
{
  "data": {
    "id": "ab799e42-edac-40ae-80f8-92328988a24c",
    "name": "Sam Lee",
    "email": "sam@example.com",
    "role": "admin",
    "isActive": true,
    "lastLoginAt": null,
    "createdAt": "2026-12-22T14:00:00.000Z",
    "updatedAt": "2026-12-23T15:10:00.000Z"
  }
}
```

- Role changes take effect on the next request. Deactivation revokes all of the target's sessions before success. If the caller deactivates their own account, clear signed-in state immediately.
- Reactivation is possible after administrative deactivation. The user must sign in again. A lock from incorrect passwords requires operator recovery and causes `409 ACCOUNT_LOCKED` on attempted reactivation.
- Demoting or deactivating the last active owner returns `409 LAST_OWNER`. Another active owner must exist first.

## Sign out

`POST /api/auth/sign-out` · `signOut` · Requires a valid session for `owner`, `admin` or `user`. Send no body. A supplied body is ignored up to the 8192-byte limit.

**200** returns `{"success":true}` and clears the session cookie with `Max-Age=0`. Only the current session is revoked. Clear local signed-in state. Other sessions remain valid.

Repeating the request with a revoked or missing cookie returns `401 UNAUTHENTICATED`. A `503 SERVICE_UNAVAILABLE` or network failure leaves revocation unconfirmed. Offer a retry and avoid reporting successful sign-out.

## Categories

Use an active session for every request. All three roles can read active categories. Only owners and admins can create, edit or delete them. Use a UUID for `{id}`. A missing or deleted category returns `404 NOT_FOUND` on a fresh detail, edit or delete request. Unknown and repeated query fields are invalid. Detail, creation and edit accept no query fields. JSON bodies must be flat objects with unique, known fields.

### Idempotent requests

Send exactly one `Idempotency-Key` UUID header on each category mutation, including DELETE. For example, send `Idempotency-Key: 9a7db490-4488-43ff-b6df-4b3f3c024203` on the create request below. Generate a new key for each new action. Reads and Access operations need no key.

If delivery is uncertain or the server returns 503, retry the same path, parsed query and semantic body with the original key within 24 hours of completion. The scope is the installation, authorized staff profile, operation and key. A new session for that profile can recover the original status and body, including a historical `productCount` or an empty 204. Authorization runs again before replay. Current existence and versions are checked only on a miss. A replay gets a fresh request ID and leaves expiry unchanged. Different input under a live key conflicts. Reconcile before retrying after expiry or across incompatible releases. See [decision 005](005-idempotency.md#release-compatibility).

### Create category

`POST /api/v1/admin/categories` · `createCategory` · Send a required `name` and optional `description`.

```json
{ "name": "Café", "description": "Hot drinks" }
```

The trimmed name must be 1–100 UTF-16 code units, contain no controls or line separators and have a nonempty normalized key. Active names must be unique after normalization. A deleted name can be reused. The trimmed description can contain up to 1000 UTF-16 code units. Blank, null and omitted descriptions become null on creation.

**201** returns the new category, appended after the active menu category tail. The first position is 100. This example also shows the complete `CategoryDTO` returned by detail and edit.

```json
{
  "data": {
    "id": "715aa502-3805-4b2b-9acd-53ec251462d1",
    "name": "Café",
    "description": "Hot drinks",
    "sortOrder": 100,
    "version": 1,
    "createdAt": "2026-12-28T15:00:00.000Z",
    "lastUpdatedAt": "2026-12-28T15:00:00.000Z",
    "productCount": 0
  }
}
```

### Read category

`GET /api/v1/admin/categories/715aa502-3805-4b2b-9acd-53ec251462d1` · `getCategory` · **200** returns the same envelope as creation with current values. `productCount` includes every active assigned product, regardless of configuration, availability or stock. It excludes deleted and uncategorized products and can change without a new category version.

### List categories

`GET /api/v1/admin/categories?q=cafe&offset=0&limit=10` · `listCategories` · **200** returns the active matches in normalized name then ID order. Menu positions have no effect on this order.

- `q` is an optional literal substring of the **name only**. The shared normalizer decomposes to NFD, removes combining marks, trims, lowercases and recomposes to NFC. Interior whitespace, `%`, `_` and quotes retain their literal meaning. The trimmed query has a 1000 UTF-16 code unit limit and must normalize to a nonempty key. Descriptions never participate.
- `offset` defaults to 0 and accepts nonnegative safe integers. `limit` defaults to 25 and accepts 10, 25 or 50. Use canonical decimal strings without signs, whitespace, fractions, exponents or leading zeros.
- `total` counts all matches before pagination, including when the requested page is empty. For example, `GET /api/v1/admin/categories?q=cafe&offset=10&limit=10` with one match returns the following page.

```json
{ "data": [], "pagination": { "offset": 10, "limit": 10, "total": 1 } }
```

### Edit category

`PATCH /api/v1/admin/categories/715aa502-3805-4b2b-9acd-53ec251462d1` · `updateCategory` · Send a positive safe integer `expectedVersion` as a JSON number and at least one of `name` or `description`. Creation's text rules apply. Omission preserves the field. Null or blank clears the description.

```json
{ "expectedVersion": 1, "description": null }
```

**200** returns the merged category. An effective change, including a display-only name change, advances the version once. A true no-op saves the response without changing the version, timestamp, audit or menu order. A stale version still conflicts. Edits leave product rows and menu positions intact.

```json
{
  "data": {
    "id": "715aa502-3805-4b2b-9acd-53ec251462d1",
    "name": "Café",
    "description": null,
    "sortOrder": 100,
    "version": 2,
    "createdAt": "2026-12-28T15:00:00.000Z",
    "lastUpdatedAt": "2026-12-28T15:05:00.000Z",
    "productCount": 0
  }
}
```

### Delete category

`DELETE /api/v1/admin/categories/715aa502-3805-4b2b-9acd-53ec251462d1?expectedVersion=2` · `deleteCategory` · Supply exactly one positive safe integer in canonical decimal query form and no body. The largest safe integer for any version or offset is 9,007,199,254,740,991.

**204** has no response content. One transaction unlinks every active assigned product, advances each affected version and timestamp, soft-deletes the category and increments the menu revision once, even for an empty category. Enabled menu members append after the existing uncategorized menu tail in their prior `(sortOrder, id)` order. Other products keep their positions. Deleted products retain their historical references. The audit and replay record commit with the changes. A plan that cannot fit the [proof budgets](005-idempotency.md#category-membership-proofs) fails safely with 503 before dispatch.

## Errors

Except for the [sign-in 401](#sign-in), errors have the following shape. Use the HTTP status and stable code for client logic. In JavaScript, `body.error?.code ?? body.code` handles both error formats. The API supplies a single message and no field-level error list. The body's `requestId` matches `X-Request-Id`. For sign-in denial, read the ID from the header.

```json
{
  "error": {
    "code": "SESSION_EXPIRED",
    "message": "Your session has expired. Sign in again.",
    "requestId": "33af96ee-49b1-42d4-88d7-f07e5e42465c"
  }
}
```

| HTTP | Code                        | Applies to                                        | Meaning and client action                                                                                                             |
| ---- | --------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `IDEMPOTENCY_KEY_REQUIRED`  | Category mutations                                | Supply one key for the action.                                                                                                        |
| 400  | `INVALID_IDEMPOTENCY_KEY`   | Category mutations                                | Send one RFC variant UUID, version 1–8.                                                                                               |
| 400  | `INVALID_JSON`              | All JSON requests                                 | The JSON is malformed or the body is empty. Check serialization.                                                                      |
| 401  | `INVALID_EMAIL_OR_PASSWORD` | Sign-in only                                      | Read `body.code`. Show a generic sign-in error.                                                                                       |
| 401  | `UNAUTHENTICATED`           | All protected operations                          | Missing, invalid, revoked or unrecognized cookie, inactive account or missing profile. Clear signed-in state and show sign-in.        |
| 401  | `SESSION_EXPIRED`           | All protected operations                          | The server recognized an expired session. Clear signed-in state, explain expiration and show sign-in.                                 |
| 403  | `CSRF_INVALID`              | All operations                                    | Missing required or mismatched origin. Check the Manager origin and port. CORS may prevent browser code from reading the response.    |
| 403  | `FORBIDDEN`                 | Profile edits and category mutations              | The caller lacks permission or lost it during the write. Keep the session and recheck the current role.                               |
| 404  | `NOT_FOUND`                 | Profile edits and category detail, edit or delete | The target profile or active category is missing. Also check the method and path for an unknown route.                                |
| 409  | `IDEMPOTENCY_CONFLICT`      | Category mutations                                | This key already identifies different input. Recover the original request or start a distinct action.                                 |
| 409  | `CATEGORY_NAME_CONFLICT`    | Category create and edit                          | Choose a name with a distinct normalized key.                                                                                         |
| 409  | `VERSION_CONFLICT`          | Category edit and delete                          | Reload the category and review changes before resubmitting.                                                                           |
| 409  | `CATALOG_CONFLICT`          | Category mutations                                | A related count, membership, order or other guarded value changed. Refresh the affected data before retrying.                         |
| 409  | `LAST_OWNER`                | Edit user only                                    | Keep at least one active owner.                                                                                                       |
| 409  | `ACCOUNT_LOCKED`            | Edit user only                                    | Reactivation requires operator password recovery.                                                                                     |
| 413  | `FILE_TOO_LARGE`            | All mutations, including Access                   | The request body exceeds 8192 bytes. Reduce it.                                                                                       |
| 415  | `UNSUPPORTED_MEDIA_TYPE`    | All JSON requests                                 | Missing or incorrect `Content-Type`. Send `application/json`.                                                                         |
| 422  | `VALIDATION_ERROR`          | All JSON requests and category routes             | Check path UUID, query fields, required fields, types, limits and unexpected or repeated keys. An empty JSON object fails validation. |
| 429  | `RATE_LIMITED`              | Sign-in only                                      | Wait for `Retry-After` seconds before the next attempt.                                                                               |
| 503  | `SERVICE_UNAVAILABLE`       | All operations                                    | Check the API origin or retry later. Keep the request ID for diagnostics.                                                             |

A network failure or 5xx response does not establish whether the user is signed out. Keep session state until it can be checked. Never log passwords or cookies.

## Machine-readable contract

Run `pnpm --silent openapi` in `orient-system-be` to print the OpenAPI 3.1 JSON with the operation IDs above, security requirements, headers and schemas. For local testing, see the [setup guide](../../README.md#first-setup). See [session delivery](003-session-delivery.md) for sign-in failures and cleanup.

When generating a JavaScript client, check that the validator uses Unicode mode (`u`) for the `UserDTO.name` response pattern. It uses `\p{Cc}` to exclude control characters. Without Unicode mode, a validator can reject a valid name such as `Chen` and accept control characters.

Category name patterns use explicit control and separator ranges for compatibility with validators that omit Unicode mode. Request schemas describe raw strings before trimming and decimal conversion. Response schemas describe the projected values. JSON Schema lengths or Unicode regex quantifiers can count code points differently from JavaScript UTF-16 units. The server checks trimmed lengths, nonempty normalized keys, numeric safety, timestamp precision and chronology, and database-dependent uniqueness and versions. It also handles blank-to-null conversion, byte limits and repeated fields. A generated validator alone cannot enforce all these rules.

The category handler checks duplicate JSON keys against Hono's cached original text. Parsing and reserializing would discard earlier occurrences. Escaped spellings such as `"n\u0061me"` and `"name"` denote the same key. This check assumes one flat object. Nested Product objects need per-object key tracking and must not reuse it unchanged.
