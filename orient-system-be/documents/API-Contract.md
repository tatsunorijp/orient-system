# Manager API contract

This reference covers all HTTP operations currently exposed by the backend. Start with [browser requests](#browser-requests) for connection settings and [errors](#errors) for the complete status and code map.

| Operation                                 | Method and path                        | Session required | Allowed roles                 | Success response                                     |
| ----------------------------------------- | -------------------------------------- | ---------------- | ----------------------------- | ---------------------------------------------------- |
| [Sign in](#sign-in)                       | `POST /api/auth/sign-in/email`         | No               | Any active account            | `{ redirect: false, data: SessionDTO }` and a cookie |
| [Read session](#read-session)             | `GET /api/v1/admin/session`            | Yes              | `owner`, `admin`, `user`      | `{ data: SessionDTO }`                               |
| [Edit own name](#edit-own-name)           | `PATCH /api/v1/admin/users/me`         | Yes              | `owner`, `admin`, `user`      | `{ data: UserDTO }`                                  |
| [Edit user](#edit-user)                   | `PATCH /api/v1/admin/users/{id}`       | Yes              | `owner`, `admin`              | `{ data: UserDTO }`                                  |
| [Sign out](#sign-out)                     | `POST /api/auth/sign-out`              | Yes              | `owner`, `admin`, `user`      | `{"success":true}` and cookie removal                |
| [List categories](#list-categories)       | `GET /api/v1/admin/categories`         | Yes              | `owner`, `admin`, `user`      | 200 `{ data: CategoryDTO[], pagination }`            |
| [Read category](#read-category)           | `GET /api/v1/admin/categories/{id}`    | Yes              | `owner`, `admin`, `user`      | 200 `{ data: CategoryDTO }`                          |
| [Create category](#create-category)       | `POST /api/v1/admin/categories`        | Yes              | `owner`, `admin`              | 201 `{ data: CategoryDTO }`                          |
| [Edit category](#edit-category)           | `PATCH /api/v1/admin/categories/{id}`  | Yes              | `owner`, `admin`              | 200 `{ data: CategoryDTO }`                          |
| [Delete category](#delete-category)       | `DELETE /api/v1/admin/categories/{id}` | Yes              | `owner`, `admin`              | 204, empty                                           |
| [List products](#list-products)           | `GET /api/v1/admin/products`           | Yes              | `owner`, `admin`, `user`      | 200 `{ data: ProductDTO[], pagination }`             |
| [Read product](#read-product)             | `GET /api/v1/admin/products/{id}`      | Yes              | `owner`, `admin`, `user`      | 200 `{ data: ProductDTO }`                           |
| [Create product](#create-product)         | `POST /api/v1/admin/products`          | Yes              | `owner`, `admin`              | 201 `{ data: ProductDTO }`                           |
| [Edit product](#edit-product)             | `PATCH /api/v1/admin/products/{id}`    | Yes              | `owner`, `admin`              | 200 `{ data: ProductDTO }`                           |
| [Delete product](#delete-product)         | `DELETE /api/v1/admin/products/{id}`   | Yes              | `owner`, `admin`              | 204, empty                                           |
| [Read admin menu](#menu)                  | `GET /api/v1/admin/menu`               | Yes              | `owner`, `admin`, `user`      | 200 `{ data: AdminMenuData }`                        |
| [Replace menu order](#replace-menu-order) | `PATCH /api/v1/admin/menu/order`       | Yes              | `owner`, `admin`              | 200 `{ data: { orderVersion } }`                     |
| [Read public menu](#public-menu)          | `GET /api/v1/public/menu`              | No               | Public                        | 200 `{ data: PublicMenuData }`                       |
| [Upload image](#media)                    | `POST /api/v1/admin/media`             | Yes              | `owner`, `admin`              | 201 `{ data: MediaUploadData }`                      |
| [Preview image](#media)                   | `GET /api/v1/admin/media/{key}`        | Yes              | `owner`, `admin`, `user`      | 200 image bytes                                      |
| [Delete image](#media)                    | `DELETE /api/v1/admin/media/{key}`     | Yes              | `owner`, `admin`              | 204, empty                                           |
| [Published image](#media)                 | `GET /api/v1/public/media/{key}`       | No               | Public subject to publication | 200 image bytes                                      |

Only category and product list and deletion operations take query parameters. There are no HTTP endpoints for listing users, registration, password changes, recovery or session refresh. Account creation and recovery require an operator.

## Browser requests

- Append the full path above to the installation's `apiBaseUrl`. Locally, the Manager runs at `https://localhost:5173` and the API at `https://localhost:8787`. Keep the two HTTPS origins on the same site. The installation determines the restaurant. Omit `tenantId`.
- Set `credentials: "include"` on every Manager fetch, including sign-in. The browser manages the host-only `__Secure-better-auth.session_token` cookie (`Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`). Never store credentials or session tokens in JavaScript storage. No bearer token is needed.
- The browser supplies `Origin`. For non-browser clients using Manager routes, send the exact configured Manager origin on `POST`, `PATCH`, `PUT`, `DELETE` and `OPTIONS`. On administrative `GET`, it may be absent but must match if present. The public image route does not use Manager CORS. An allowed CORS preflight returns `204`. The default permits `GET`, `POST`, `PATCH`, `PUT`, `DELETE` and `Content-Type`. Only a category, product, menu order or media mutation preflight for the matching method and path allows `Idempotency-Key` alongside `Content-Type` and advertises just that method. The routing table above still defines which operations exist. A permitted preflight grants no authorization.
- Send UTF-8 JSON with `Content-Type: application/json` for sign-in, both profile edits, and creation and editing of categories and products. The body limit is **8192 bytes**. Send only the documented fields. Unknown keys, wrong types and unexpected `null` values fail validation. See the Catalog field rules below for nullable values.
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

### Catalog text

Category and product names, descriptions, product subtitles and decoded `q` values must be well-formed Unicode. An unpaired UTF-16 surrogate in valid JSON such as `{"name":"Tea\uD800"}` returns `422 VALIDATION_ERROR` before replay lookup or write planning. Invalid JSON syntax, including an incomplete Unicode escape, returns `400 INVALID_JSON`. Valid pairs count as two UTF-16 code units. Trimming and search normalization leave the spelling and accents of the trimmed display text intact.

### Idempotent requests

Send exactly one `Idempotency-Key` UUID header on each category, product, menu order or media mutation, including DELETE. For example, send `Idempotency-Key: 9a7db490-4488-43ff-b6df-4b3f3c024203` on the create request below. Generate a new key for each new action. Reads and Access operations need no key.

If delivery is uncertain or the server returns 503, retry the same path, parsed query and semantic body with the original key within 24 hours of completion. The scope is the installation, authorized staff profile, operation and key. A new session for that profile can recover the original status and body, including a historical `productCount` or product snapshot or an empty 204. Authorization runs again before replay. Current existence and versions are checked only on a miss. A replay gets a fresh request ID and leaves expiry unchanged. Different input under a live key conflicts. Reconcile before retrying after expiry or across incompatible releases. See [decision 005](005-idempotency.md#release-compatibility).

Well-formed requests keep their existing fingerprints and replay behavior. A retry containing a previously accepted unpaired surrogate now fails validation even with the original key. A matching stored snapshot that fails the current text checks returns `503 SERVICE_UNAVAILABLE`. Existing rows and records are unchanged. Reconcile any uncertain historical write against current data before submitting corrected text.

### Create category

`POST /api/v1/admin/categories` · `createCategory` · Send a required `name` and optional `description`. Even an empty category needs one place in the [complete menu](#menu-capacity).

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

## Products

All active staff roles can read the complete administrative product, including purchase price. Only owners and admins can create, edit or delete. Follow the [idempotency rules](#idempotent-requests) for all three mutations. Use a UUID for `{id}`. A fresh request for a missing or deleted product returns `404 NOT_FOUND`. Only list and delete take query parameters. Repeated and unknown parameters are invalid.

The [Catalog text rules](#catalog-text) apply to product writes and name searches.

### Read product

`GET /api/v1/admin/products/{id}` · `getProduct` · **200** returns the full product. The following example also shows the success envelope for create and edit. All fields are present. The active category supplies `categoryName`, which may change independently of the product version. An unassigned product has null category ID and name.

```json
{
  "data": {
    "id": "ebf08d08-6728-4689-967c-a591efcb61ca",
    "name": "Green tea",
    "subtitle": null,
    "description": null,
    "categoryId": "715aa502-3805-4b2b-9acd-53ec251462d1",
    "categoryName": "Drinks",
    "imageKey": null,
    "imageUrl": null,
    "purchasePrice": 3500,
    "salePrice": 7000,
    "menu": { "isEnabled": true, "isAvailable": false },
    "inventory": {
      "isEnabled": true,
      "unit": "l",
      "stockQuantity": 1.001,
      "minimumStock": 2
    },
    "stockStatus": "low_stock",
    "sortOrder": 100,
    "version": 1,
    "createdAt": "2026-12-31T12:00:00.000Z",
    "lastUpdatedAt": "2026-12-31T12:00:00.000Z"
  }
}
```

### List products

`GET /api/v1/admin/products?q=tea&status=menu&limit=10` · `listProducts` · **200** returns `{ data: ProductDTO[], pagination: { offset, limit, total } }`. Combine filters with AND. Only active products participate. Sort by normalized name, then ID. The same [pagination rules](#list-categories) apply, including a total before slicing and a valid empty page beyond the end.

- `q` matches a literal name substring with the [category normalizer](#list-categories). Trim to a single line of at most 100 UTF-16 code units with a nonempty normalized key. Omit it for an unrestricted search. Subtitles and descriptions are excluded.
- `categoryId` accepts a category UUID or `uncategorized` for null assignments. Omission includes every group.
- `status=menu` selects enabled menu members, including manually unavailable or out-of-stock products. `not_menu` selects missing or disabled menu configurations. `low_stock` and `out_of_stock` select the corresponding derived status.
- Stock is `not_tracked` for missing or disabled inventory. Enabled inventory at zero is `out_of_stock`. A positive quantity at or below a non-null minimum is `low_stock`. Other enabled inventory is `in_stock`. Stock never changes manual availability.

### Create product

`POST /api/v1/admin/products` · `createProduct` · **201** returns the new product at version 1 with identical creation and update times. Only `name` is required. Repeated names are valid. The remaining writable fields default to null.

- Trim text before measuring UTF-16 code units. Name must have a nonempty normalized key and at most 100 units. Subtitle allows 150 and description 1000. Name and subtitle must be single-line. Blank subtitle or description becomes null.
- Supply an active `categoryId` or null. An invalid assignment gives `422 VALIDATION_ERROR`. A concurrent change to a guarded reference or order dependency can give `409 CATALOG_CONFLICT`.
- `purchasePrice` and `salePrice` are nullable nonnegative safe integers in installation currency minor units. Zero is a price. Purchase price is a reference cost per inventory unit when configured, otherwise per product. Sale price applies to the offered product. Enabling menu membership requires a sale price even when unavailable.
- `menu` and `inventory` are independent. Each first configuration requires a boolean `isEnabled`. Only an enabled menu configuration needs [menu capacity](#menu-capacity). Manual `menu.isAvailable` defaults to true. Inventory also requires `unit` and `stockQuantity`. `minimumStock` defaults to null. Quantities are nonnegative JSON numbers through 8,796,093,022,208. Use whole numbers for `unit` and `pair`, and up to three decimal places for `kg`, `g`, `l` and `ml`.
- Supply a ready installation `imageKey` to attach or replace an image. The server sets `imageUrl` and rejects it as input. Omission or null on creation leaves both fields null. On PATCH omit the key to preserve the pair or send null to clear both. A matching pair and version is a no-op. An image edit advances the product once, even with other changes. It leaves the menu revision alone unless the same request changes membership or group. Invalid assignments return 422. A lost readiness race returns 409 `CATALOG_CONFLICT`. Old assets remain available for explicit removal.

### Edit product

`PATCH /api/v1/admin/products/{id}` · `updateProduct` · **200** returns the merged product. Send a positive safe integer `expectedVersion` and at least one writable field. Nested patches must be nonempty. Omission preserves data at each level. Null clears nullable scalar fields subject to the price and image rules. A null configuration can only leave an absent configuration absent. Disable with `isEnabled: false` to retain saved settings.

First enabling or re-enabling the product requires [menu capacity](#menu-capacity). Moving an already enabled product between groups consumes no additional space.

Changing the unit requires explicit stock and minimum, including a null minimum if applicable. Also supply `purchasePrice` if a price was already set. The server does no automatic conversion.

```json
{
  "expectedVersion": 1,
  "purchasePrice": null,
  "inventory": { "unit": "ml", "stockQuantity": 1001, "minimumStock": null }
}
```

An effective change advances version and update time once, even when several fields change together. A matching no-op records a replay without changing the entity, audit or order. A stale version still conflicts. See [product ordering](004-catalog-persistence.md#product-changes) for position and revision rules.

### Delete product

`DELETE /api/v1/admin/products/{id}?expectedVersion=2` · `deleteProduct` · Supply a positive safe integer in canonical decimal form and no body. **204** is empty, including on replay. Soft deletion advances the version and removes the product from active lists and category counts. The historical row retains its category reference, image pair, prices and configurations.

## Menu

The three operations reject query fields. GET accepts no body. Both reads return complete ordered arrays, including empty arrays for an empty menu. There are no filters, pages, synthetic categories or per-group calls. The technical limit is **1,500 real categories plus products combined** in each returned projection. Admin and reorder count every active category and enabled active member. Public counts only visible members and their real groups. A larger set, integrity failure or unrepresentable plan returns `503 SERVICE_UNAVAILABLE`. Never truncate, submit subsets or split the order. Check [measured capacity](004-catalog-persistence.md#menu-snapshots-and-query-plans) before imports.

`GET /api/v1/admin/menu` · `getAdminMenu` · All active staff receive **200** with `{ data: { orderVersion, categories: CategoryDTO[], products: ProductDTO[] } }` from one snapshot. The positive revision tracks structure and order. The [category DTO](#create-category) includes every active assigned product in its count, even when absent from the menu. Derive section counts from returned members. The [full product DTO](#create-product) includes cost, price, image pair, category name, configurations, stock status, entity version and timestamps. Disabled, unconfigured and deleted products are absent. Manual unavailability and zero tracked stock keep enabled products in this snapshot.

Categories use ascending `(sortOrder, id)`. Products follow the category sequence, then ascending `(sortOrder, id)` within each group. Products with null category ID and name come last. Ordinary category and product lists keep their normalized-name order.

### Replace menu order

`PATCH /api/v1/admin/menu/order` · `reorderMenu` · Owner or admin only. Send the Manager origin, cookie, one [idempotency key](#idempotent-requests) and `application/json` up to **131,072 UTF-8 bytes** inclusive. Keep the original revision and full draft even when the display is filtered.

```json
{
  "expectedOrderVersion": 7,
  "categories": [
    {
      "categoryId": "11111111-1111-4111-8111-111111111111",
      "productIds": ["33333333-3333-4333-8333-333333333333"]
    },
    { "categoryId": "22222222-2222-4222-8222-222222222222", "productIds": [] },
    {
      "categoryId": null,
      "productIds": ["44444444-4444-4444-8444-444444444444"]
    }
  ]
}
```

Include each active category exactly once, even empty ones, and each active enabled member exactly once in its original group. Include the final null group only when it has members. Send `categories: []` for a completely empty catalog. The two array levels define order. IDs normalize to lowercase. Supply no positions or other fields. Use product edit for category moves.

**200** returns exactly `{"data":{"orderVersion":8}}` for an effective change from 7. The server spaces changed sequences in steps of 100. Only rows with different persisted positions advance their version and receive the monotonic update time. A logical no-op preserves ties, gaps, versions, timestamps and revision and records only the receipt. A matching authorized retry returns the original revision even after subsequent edits.

- **400** covers malformed JSON and missing or invalid keys. **401/403** follow the [session and origin rules](#errors). **413** means the encoded body is too large. **415** requires JSON.
- **422 VALIDATION_ERROR** covers structural errors, including repeated JSON keys, unknown fields, nonpositive or unsafe revision, repeated canonical IDs and an empty or misplaced null group. **409 CATALOG_CONFLICT** covers missing, extra or misplaced members or groups and guarded dependency drift. **409 VERSION_CONFLICT** means a stale order revision, including a stale no-op. **409 IDEMPOTENCY_CONFLICT** means a live key was used for different semantic input.
- After a timeout or uncertain **503**, preserve the exact draft and key for an authorized retry within 24 hours. After a definitive conflict, reload and reconcile before a new action. Persistent capacity, configuration or integrity failures require operator review.

### Public menu

`GET /api/v1/public/menu` · `getPublicMenu` · **200** returns only these fields.

```json
{
  "data": {
    "currency": "PYG",
    "categories": [
      {
        "id": "11111111-1111-4111-8111-111111111111",
        "name": "Drinks",
        "description": null
      }
    ],
    "products": [
      {
        "id": "33333333-3333-4333-8333-333333333333",
        "categoryId": "11111111-1111-4111-8111-111111111111",
        "name": "Tea",
        "subtitle": null,
        "description": null,
        "imageUrl": null,
        "salePrice": 0
      }
    ]
  }
}
```

Use a simple GET with `credentials: "omit"`. Only this exact GET advertises `Access-Control-Allow-Origin: *`, with no credential grant or public write preflight. Application cookies and Authorization headers do not affect the response. Infrastructure Access may still gate all staging traffic. The installation supplies `CURRENCY` as `PYG` or `USD`. Missing, malformed or unsupported values give 503. `salePrice` is an unchanged integer in minor units. The current Manager formats PYG.

A visible product is active, enabled, manually available and priced, with no enabled zero-stock tracking. Zero price and positive low stock qualify. Only referenced active categories appear, in the same relative order as admin. A null assignment stays last. The optional image URL points to [published media](#publication-and-deletion). Each subsequent image GET independently checks current publication and ready bytes. These reads do not guarantee later availability.

### Menu capacity

The complete menu can contain **1,500 entities**. Each active category counts once, even if empty. Each active product with `menu.isEnabled` set to true counts once, including uncategorized, unavailable and zero-stock items. The virtual group adds nothing. Deleted rows and disabled or absent memberships are excluded. Products outside the menu can still be stored.

Category creation, enabled product creation and enabling previously absent or disabled membership each require one free place. Authorized completed requests replay first. A fresh, otherwise valid addition at or above 1,500 returns **422 MENU_CAPACITY_EXCEEDED**. The request ID matches the `X-Request-Id` header.

```json
{
  "error": {
    "code": "MENU_CAPACITY_EXCEEDED",
    "message": "The menu has reached its maximum capacity.",
    "requestId": "38ca5eaa-b5bd-46a2-a919-2d9a29cfd55d"
  }
}
```

Invalid fields still return **422 VALIDATION_ERROR** and a stale product version returns **409 VERSION_CONFLICT**. An addition that loses the admission race after planning returns **409 CATALOG_CONFLICT** after checking for a completed request. These rejections leave entities, versions, configurations, the menu revision, business audits and successful completions unchanged. A **503 SERVICE_UNAVAILABLE** after dispatch can mean the write committed and its acknowledgement was lost.

For an oversized import, use the paginated category list and `products?status=menu` to inspect the two totals. Owners and admins can disable membership, delete enabled products or delete categories. Deleting a category releases one place and leaves enabled products uncategorized. Non-menu creation, category and product field edits, image changes and moves remain available. Resume full reads and reorder at 1,500 or below. Allow room for the next addition.

### FE-06 handoff

Keep one cancelable complete draft and disable competing mutations while reordering. After success or replay, read the menu again under the original authentication scope. The receipt can be historical. Cancel affected reads before targeted invalidation.

For a capacity hint, add the two full admin array lengths. A filtered view, public projection or sum of `productCount` values is unreliable. Keep ordinary category and product actions accessible if the complete menu cannot load. Refresh affected data on a conflict.

The following behavior is approved for future FE-06 implementation. Handle **422 MENU_CAPACITY_EXCEEDED** as a definitive rejection only when no earlier attempt remains unresolved. If an earlier attempt may have committed, preserve the original request, idempotency key and existing uncertain-outcome recovery flow. A later capacity response cannot settle that earlier attempt. Never retry the mutation automatically.

For a definitive capacity rejection, close `LoadingModal` and show the existing error `Alert` as a modal above the editor. Show only `OK`. Omit `Cancelar` and `Reintentar`, any in-editor `InlineAlert` for capacity and any error `Toast`. Dismissal returns the operator to the same editor with the draft and any confirmed uploaded image key intact. Use a fresh key for a deliberate new action.

Proposed localized messages for FE-06

- Category creation — “El menú alcanzó su capacidad máxima. Eliminá una categoría o quitá un producto del menú para liberar espacio.”
- Product creation or editing — “El menú alcanzó su capacidad máxima. Liberá espacio o guardá este producto fuera del menú.”

| Change                          | Refresh                                                                                |
| ------------------------------- | -------------------------------------------------------------------------------------- |
| Category create, edit or delete | Categories, options, products and menu                                                 |
| Product create, edit or delete  | Products, categories and menu, plus options on assignment changes                      |
| Inline availability             | Products and menu                                                                      |
| Reorder                         | Menu and category and product lists and details. Name-ordered options can stay cached. |

## Media

No media route accepts query fields. Only POST accepts a body. Supply one [idempotency key](#idempotent-requests) for each upload or deletion. Use a separate key for the product save. Use the returned opaque key literally as one path segment. Accepted characters are ASCII letters, digits, dot, underscore, tilde and hyphen, with 1–1024 characters excluding single and double dot. New keys are server-generated UUIDs. Never construct a bucket URL.

### Upload and preview

`POST /api/v1/admin/media` · `uploadMedia` · Send browser `FormData` with exactly one nonempty file named `file`. Let the browser set the multipart boundary. A conventional part contains Content-Disposition with the field name and a quoted filename followed by a matching Content-Type. Filenames have no business meaning. Only static JPEG, PNG and WebP are accepted. Both dimensions must be positive. The inclusive limits are **2,097,152 bytes (2 MiB), 4096 pixels per side and 12,000,000 total pixels**. A 4000 × 3000 image meets the pixel limit. A 4096 × 4096 image exceeds it. The complete envelope is limited to 2,162,688 bytes even without a reliable length header. Boundaries are limited to 70 characters and part headers to 8192 bytes. A file or envelope over the limit returns 413. An unsupported request media type returns 415. Malformed framing, MIME mismatch, unsupported image formats, invalid dimensions or animation return 422 before any reservation, R2 write, metadata, business audit or completion.

**201** returns a stable public route even for an unpublished upload.

```json
{
  "data": {
    "key": "a3cf85bf-b8a8-4753-b1d8-46a184430e54",
    "url": "https://api.example.com/api/v1/public/media/a3cf85bf-b8a8-4753-b1d8-46a184430e54",
    "contentType": "image/png",
    "sizeBytes": 4096
  }
}
```

The Worker reads JPEG frame dimensions and follows scans through the end marker, including progressive scans. It checks PNG IHDR, data and end chunks and rejects APNG controls or frame data. It checks WebP RIFF framing, VP8 or VP8L dimensions and any VP8X canvas, rejecting animation flags and chunks. Static transparency is supported. GIF, SVG, HEIC, HEIF and AVIF uploads are unsupported.

The backend stores the exact validated bytes without resizing, compression, format conversion or metadata removal. Structural validation cannot guarantee successful pixel decoding or detect every malicious payload. Embedded location data can become public. Select images accordingly.

After a 503 or lost response, deliberately retry the same file bytes and type with the same key. A new filename or boundary is safe. Different bytes conflict even at the same size. Pending admission lasts 24 hours from reservation. Completion starts its own 24-hour replay window. Reconcile uncertain actions across either expiry before retrying. A historical 201 may refer to an image later deleted. The [recovery decision](006-media-recovery.md) explains why an old generation cannot be revived.

`GET /api/v1/admin/media/{key}` · `getAdminMedia` · All active staff can preview ready images, including unattached drafts. Use credentialed fetch from the Manager origin. Check the status before reading the response as a Blob. The existing Manager CSP permits blob previews. Revoke each object URL when replaced, cleared or unmounted. No bearer token or signed query parameter is needed.

### Publication and deletion

`GET /api/v1/public/media/{key}` · `getPublicMedia` · A cookie grants no additional access. At least one non-deleted referencing product with an active or null category needs enabled and available menu configuration, a sale price and either positive stock or no enabled tracking. Low stock qualifies. Unpublishing the last eligible reference blocks subsequent reads. Already authorized streams and downloaded copies cannot be recalled. Staging still requires Cloudflare Access on actual requests.

Both GETs stream the full image with trusted MIME, length, ETag, nosniff, request ID and no-store. Recheck every request to avoid cache invalidation races. No HEAD, range or conditional GET contract. Missing and retired assets and unavailable public images return the same 404. Missing or contradictory bytes for active metadata give 503 to administrators and 404 to public readers. Provider outages give sanitized 503 responses.

`DELETE /api/v1/admin/media/{key}` · `deleteMedia` · Send no query or body. No explicit length header is required. Any product reference, including historical rows, returns 409 `MEDIA_IN_USE`. Clear active references before deletion. **204 acknowledges logical retirement.** Reads and new associations stop immediately. The original 204 and authorized matching replay require no R2 access. A new delete of a retired key returns 404. Only [scheduled maintenance](006-media-recovery.md#ownership-and-maintenance) removes private bytes. There is no physical-erasure deadline. Unattached ready images are never automatically discarded.

### FE-05 handoff

These are future Manager requirements. The browser optimization targets do not change upload acceptance.

1. **Prepare the photo locally.** Allow reasonable originals over 2 MiB within safe browser decoding, memory and resource bounds. Give actionable feedback when a format or decoder is unavailable, including HEIC on unsupported browsers. Preserve intended orientation, aspect ratio and appropriate transparency. Avoid upscaling. Aim for a 1200–1600 pixel longest side and approximately 100–300 KB at acceptable visual quality. Prefer WebP with a supported fallback. Preview the optimized result and validate its actual encoded format, size, dimensions and pixel count against the upload contract.
2. **Upload and save separately.** Keep one continuous blocking FE-04.1 `LoadingModal` across the two operations. Use independent idempotency keys. Preserve the exact optimized bytes and MIME for upload retries. Retain a confirmed `imageKey` and reuse it if product saving fails. Track uncertain upload and product outcomes separately. Preserve session checks, stale-data handling and unknown-outcome safeguards.
3. **Clean up explicitly.** Use the keyed DELETE contract for replaced or abandoned images only after resolving the relevant operations and establishing reference safety. A timed-out or uncertain product save can still have committed. Never delete based on that uncertainty. Respect active and historical references, backend guards and durable recovery. Do not sweep arbitrary unattached uploads.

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

| HTTP | Code                        | Applies to                                       | Meaning and client action                                                                                                             |
| ---- | --------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `IDEMPOTENCY_KEY_REQUIRED`  | Catalog mutations                                | Supply one key for the action.                                                                                                        |
| 400  | `INVALID_IDEMPOTENCY_KEY`   | Catalog mutations                                | Send one RFC variant UUID, version 1–8.                                                                                               |
| 400  | `INVALID_JSON`              | All JSON requests                                | The JSON is malformed or the body is empty. Check serialization.                                                                      |
| 401  | `INVALID_EMAIL_OR_PASSWORD` | Sign-in only                                     | Read `body.code`. Show a generic sign-in error.                                                                                       |
| 401  | `UNAUTHENTICATED`           | All protected operations                         | Missing, invalid, revoked or unrecognized cookie, inactive account or missing profile. Clear signed-in state and show sign-in.        |
| 401  | `SESSION_EXPIRED`           | All protected operations                         | The server recognized an expired session. Clear signed-in state, explain expiration and show sign-in.                                 |
| 403  | `CSRF_INVALID`              | Manager operations                               | Missing required or mismatched origin. Check the Manager origin and port. CORS may prevent browser code from reading the response.    |
| 403  | `FORBIDDEN`                 | Profile edits and Catalog mutations              | The caller lacks permission or lost it during the write. Keep the session and recheck the current role.                               |
| 404  | `NOT_FOUND`                 | Profile edits and Catalog detail, edit or delete | The target profile or active Catalog resource is missing. Also check the method and path for an unknown route.                        |
| 409  | `IDEMPOTENCY_CONFLICT`      | Catalog mutations                                | This key already identifies different input. Recover the original request or start a distinct action.                                 |
| 409  | `CATEGORY_NAME_CONFLICT`    | Category create and edit                         | Choose a name with a distinct normalized key.                                                                                         |
| 409  | `VERSION_CONFLICT`          | Catalog edit, delete and reorder                 | The resource or order revision has changed. Refresh and try again.                                                                    |
| 409  | `CATALOG_CONFLICT`          | Catalog mutations                                | A related count, membership, order or other guarded value changed. Refresh the affected data before retrying.                         |
| 409  | `MEDIA_IN_USE`              | Media deletion                                   | A product, possibly historical, still references this key.                                                                            |
| 409  | `LAST_OWNER`                | Edit user only                                   | Keep at least one active owner.                                                                                                       |
| 409  | `ACCOUNT_LOCKED`            | Edit user only                                   | Reactivation requires operator password recovery.                                                                                     |
| 413  | `FILE_TOO_LARGE`            | Request body limits                              | Check the file and multipart limits for media, 131,072 bytes for reorder, and 8192 bytes for ordinary JSON. Omit bodies on reads.     |
| 415  | `UNSUPPORTED_MEDIA_TYPE`    | JSON requests and media upload                   | Send the documented JSON or multipart content type.                                                                                   |
| 422  | `VALIDATION_ERROR`          | All JSON requests and Catalog routes             | Check path UUID, query fields, required fields, types, limits and unexpected or repeated keys. An empty JSON object fails validation. |
| 422  | `MENU_CAPACITY_EXCEEDED`    | Category creation and product creation or enable | The addition exceeds [menu capacity](#menu-capacity). Preserve the draft and follow the [FE-06 handoff](#fe-06-handoff).              |
| 429  | `RATE_LIMITED`              | Sign-in only                                     | Wait for `Retry-After` seconds before the next attempt.                                                                               |
| 503  | `SERVICE_UNAVAILABLE`       | All operations                                   | Check the API origin or retry later. Keep the request ID for diagnostics.                                                             |

A network failure or 5xx response does not establish whether the user is signed out. Keep session state until it can be checked. Never log passwords or cookies.

## Machine-readable contract

Run `pnpm --silent openapi` in `orient-system-be` to print the OpenAPI 3.1 JSON with the operation IDs above, security requirements, headers and schemas. For local testing, see the [setup guide](../../README.md#first-setup). See [session delivery](003-session-delivery.md) for sign-in failures and cleanup.

When generating a JavaScript client, check that the validator uses Unicode mode (`u`) for the `UserDTO.name` response pattern. It uses `\p{Cc}` to exclude control characters. Without Unicode mode, a validator can reject a valid name such as `Chen` and accept control characters.

Catalog name and subtitle patterns use explicit control and separator ranges for compatibility with validators that omit Unicode mode. Request schemas describe raw strings before trimming and decimal conversion. Response schemas describe the projected values. JSON Schema lengths or Unicode regex quantifiers can count code points differently from JavaScript UTF-16 units. The server checks Unicode well-formedness, trimmed lengths, nonempty normalized keys, numeric safety, timestamp precision and chronology, and database-dependent uniqueness and versions. It also handles blank-to-null conversion, byte limits and repeated fields. A generated validator alone cannot enforce all these rules.

Catalog handlers check duplicate JSON keys against the original text from Hono or the bounded reorder reader. Parsing and reserializing would discard earlier occurrences. Escaped spellings such as `"n\u0061me"` and `"name"` denote the same key. Each object has its own set of decoded keys. Both configurations may supply `isEnabled` once each. Structural characters inside strings are ignored.
