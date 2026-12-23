# Restaurant Management System — API

**Version 0.4** · Proposed REST contract, pending implementation · API v1

[Models](Models.md) · [Functionalities](Functionalities.md) · [Architecture](Architecture.md)

## 1. General conventions

The example base URL is `https://api.orientfood.com.py/api/v1`. Each instance has its own URL and database binding. Requests never use `tenantId` or `restaurantId` to select a database. Require HTTPS. Use UTF-8 JSON except for multipart and CSV. Use camelCase names and follow [Models](Models.md) for enums and dates. Represent money as integer minor units (whole PYG). Use UUIDs for IDs. Reject unknown write fields to prevent mass assignment. PATCH preserves omitted fields. Set nullable fields to `null` to clear them. Reject calculated and server-controlled fields in requests. Error codes are stable. The frontend may localize labels.

### 1.1. Responses

Successful single-resource responses (`200`/`201`) use `{"data": {...}}`. Paginated collections use `{"data": [...], "pagination": {"nextCursor": null, "hasMore": false}}`. DELETE and actions without a representation return `204` with no body. Small configuration lists such as flags and hours skip pagination. Use opaque cursors with a default `limit` of 30 and a maximum of 100. Sort consistently with ID as a tiebreaker. The backend validates search parameter `q` and resource-specific filters.

```json
{
  "error": {
    "code": "PRODUCT_UNAVAILABLE",
    "message": "This product is unavailable.",
    "details": {"productId": "dc341a56-2e47-4f2c-b118-08bbd59bb501"},
    "requestId": "req-123"
  }
}
```

| HTTP | Example codes |
|---|---|
| 400 | INVALID_JSON, INVALID_QUERY |
| 401 | UNAUTHENTICATED |
| 403 | FORBIDDEN, FEATURE_DISABLED, CSRF_INVALID |
| 404 | NOT_FOUND |
| 409 | VERSION_CONFLICT, INVALID_TRANSITION, IDEMPOTENCY_CONFLICT, PRODUCT_UNAVAILABLE, ORDERS_PAUSED, ORDER_PRICE_CHANGED, PAYMENT_CONFLICT, LAST_OWNER |
| 413 | FILE_TOO_LARGE |
| 415 | UNSUPPORTED_MEDIA_TYPE |
| 422 | VALIDATION_ERROR, INVALID_SCHEDULE, MINIMUM_ORDER_NOT_MET |
| 429 | RATE_LIMITED (Retry-After when possible) |
| 500/503 | INTERNAL_ERROR, SERVICE_UNAVAILABLE |

Exclude stack traces, credentials, internal details, and excessive personal information from errors.

### 1.2. Authentication, authorization, and concurrency

Routes under `/admin/*` are administrative. Initially run locally or protect the entire Manager and administrative API behind a private perimeter validated on the server. Exclude the test actor adapter from production. The access phase proposes Better Auth with a seven-day opaque session in a host-only HttpOnly, Secure, SameSite=Lax cookie, `credentials: include`, a CORS allowlist, and Origin/CSRF checks. Each login creates an independent token. Logout revokes the server session. Reject client-supplied roles and actors. Check authorization and feature flags on the backend against active status, current permissions, and state rules. Never delegate Owner/Admin-only rights. Avoid session caching that delays revocation. Routes under `/public/*` require no login and expose only permitted data. Website integration is deferred.

Require `expectedVersion` except on creation and `Idempotency-Key` (UUID or random string up to 128 characters) for order and payment mutations. Recheck authorization before returning the original result for retries with the same payload and key. Return 409 for a different payload or conflicting version. Scope keys by operation and actor. Commit history, changes, and idempotency atomically. Calculated fields are read-only. The permission matrix represents the target contract. Implement access and flag endpoints in their respective phases.

### 1.3. Response types

Models.md defines the full domain types. These projections define the HTTP contract. Expand composite fields as described in the models.

```ts
type Id = string;
type DateTime = string;
type Money = number; // Safe integer in the currency's smallest unit
type Envelope<T> = { data: T };
type Page<T> = { data: T[]; pagination: { nextCursor: string | null; hasMore: boolean } };
type ProductPublic = {
  id: Id; categoryId: Id | null; name: string; subtitle: string | null;
  description: string | null; imageUrl: string | null; price: Money;
  unitsPerServing: number | null; isAvailable: boolean; sortOrder: number;
};
type ProductAdmin = ProductPublic & {
  imageKey: string | null; createdAt: DateTime; updatedAt: DateTime; deletedAt: DateTime | null;
};
type UserDTO = { id: Id; name: string; email: string; role: UserRole; isActive: boolean;
  lastLoginAt: DateTime | null; createdAt: DateTime; updatedAt: DateTime };
type SessionDTO = { user: UserDTO; permissions: string[]; enabledFeatures: string[]; csrfToken?: string };
type OrderItemDTO = { id: Id; productId: Id; productName: string; quantity: number;
  unitPrice: Money; total: Money; notes: string | null };
type OrderSummary = { id: Id; orderNumber: string; customerName: string;
  status: OrderStatus; fulfillmentType: FulfillmentType; source: OrderSource;
  orderedAt: DateTime; total: Money; currency: string; scheduledAt: DateTime | null; createdAt: DateTime;
  updatedAt: DateTime; version: number; itemCount: number };
type OrderDetail = OrderSummary & { customerId: Id | null; customerPhone: string | null;
  deliveryAddress: string | null; subtotal: Money; discount: Money; deliveryFee: Money;
  notes: string | null; completedAt: DateTime | null;
  cancelledAt: DateTime | null; items: OrderItemDTO[]; paymentStatus?: PaymentStatus; paymentMethod?: PaymentMethod | null;
  paymentDueAt?: DateTime | null; paidAt?: DateTime | null; paidAmount?: Money; paymentReviewRequired?: boolean };
```

During the access phase, OrderDetail includes financial fields only with `payments.read`. There is no transaction endpoint. `RestaurantPublic` contains only the operational Restaurant profile without internal timestamps. `CategoryPublic` includes id, name, description, and sortOrder. Administrative DTOs follow Models.md and omit secrets and authentication identifiers. `MediaDTO` includes key, url, contentType, sizeBytes, and createdAt. `WeeklyHoursDTO` contains seven `{dayOfWeek, intervals: TimeInterval[]}` objects. `ExceptionDTO` includes id, date, isClosed, intervals, reason, createdAt, and updatedAt. Exclude variantId, WebsiteSettings, and PaymentDTO.

## 2. Public API — contract for later integration

| Method and route | Parameters | Response |
|---|---|---|
| GET `/public/storefront` | — | RestaurantPublic, public operational settings, and public flags |
| GET `/public/menu` | — | `{currency, categories: CategoryPublic[], products: ProductPublic[]}` |
| GET `/public/hours` | `from`, `to` (local dates, default today through 30 days ahead, maximum 90 days) | `{timezone, weeklyHours, exceptions, isOpenNow, nextOpeningAt}` |

Limit the settings exposed by `/public/storefront` to `acceptsOrders`, `minimumOrderAmount`, `deliveryFee`, `defaultPreparationTimeMinutes`, accepted methods, and the storefrontOrdering, delivery, pickup, dineIn, scheduledOrders, and directWebOrders flags. Keep user, reporting, and audit settings internal. Use a short public cache (proposed 30 seconds, ETag, and checkout revalidation). Never cache administrative data. The server calculates `isOpenNow` independently of whether the restaurant accepts new orders.

The following example shows the complete menu response for a one-item catalog.

```json
{
  "data": {
    "currency": "PYG",
    "categories": [],
    "products": [
      {
        "id": "dc341a56-2e47-4f2c-b118-08bbd59bb501",
        "categoryId": null,
        "name": "Harumaki — 2 units",
        "subtitle": "2 units",
        "description": "Vegetable spring roll",
        "imageUrl": null,
        "price": 15000,
        "unitsPerServing": 2,
        "isAvailable": true,
        "sortOrder": 1
      }
    ]
  }
}
```

A website with a cart may use API data and open WhatsApp via `https://wa.me/<number>?text=<encoded-message>`. The MVP has no public order POST. Each website controls its own layout and workflow. WhatsApp neither confirms orders nor authenticates a system channel.

## 3. Sessions and users — later phase

Mount Better Auth at `/api/auth/*` outside `/api/v1` using the pinned version's native protocol. Avoid duplicate login and password endpoints. Generate the final contract after Workers and D1 testing.

| Method and route | Permission | Request | Response |
|---|---|---|---|
| POST `/api/auth/sign-in/email` | Public, rate limited | `{email,password}` | Better Auth session and Set-Cookie |
| POST `/api/auth/sign-out` | Session | Per Better Auth | Revokes the current session and clears the cookie |
| GET `/admin/session` | Session | — | SessionDTO |
| GET `/admin/users` | users.manage | q, role, isActive, cursor, limit | Page<UserDTO> |
| GET `/admin/users/{id}` | users.manage | — | UserDTO |
| POST `/admin/users` | users.manage | `{name,email,role}` | 201 UserDTO with secure manual activation |
| PATCH `/admin/users/{id}` | users.manage | `{name?,isActive?}` | UserDTO |
| PUT `/admin/users/{id}/role` | admins.manage | `{role}` | UserDTO |
| GET `/admin/users/{id}/permissions` | access.manage | — | `{role,basePermissions,grantedPermissions,effectivePermissions}` |
| PUT `/admin/users/{id}/permissions` | access.manage | `{permissions:string[]}` | Same object |

Admin manages only USER targets and cannot promote them. Owner manages ADMIN and USER accounts while preserving the last Owner. Owner creation or transfer requires a protected process with no public endpoint. Grant only eligible rights, excluding editCompleted, reopen, and backdate. Verify and audit manual recovery. Exclude public email reset endpoints in this phase. Define the exact activation and reset workflow after framework validation. Never send plaintext passwords or log recovery tokens. Revoke sessions on deactivation or reset.

## 4. Feature flags and operational profile

| Method and route | Permission | Request | Response |
|---|---|---|---|
| GET `/admin/features` | features.manage | — | FeatureFlagDTO[] (access phase) |
| PATCH `/admin/features/{key}` | features.manage | `{enabled:boolean}` | FeatureFlagDTO (access phase) |
| GET `/admin/restaurant` | restaurant.manage | — | RestaurantAdmin |
| PATCH `/admin/restaurant` | restaurant.manage | `{name?,phoneNumber?,email?,address?,latitude?,longitude?,timezone?,locale?,currency?}` | RestaurantAdmin |
| GET `/admin/settings` | restaurant.manage | — | RestaurantSettingsDTO |
| PATCH `/admin/settings` | restaurant.manage | `{acceptsOrders?,minimumOrderAmount?,defaultPreparationTimeMinutes?,deliveryFee?,acceptedPaymentMethods?}` | RestaurantSettingsDTO |

Exclude WebsiteSettings and corporate logo endpoints. Lock currency after the first order. Start with code defaults. Only the Owner may change flags once available. Keep fulfillment options valid for accepted orders.

## 5. Catalog and media — MVP

| Method and route | Permission | Request | Response |
|---|---|---|---|
| GET `/admin/categories` | catalog.read | `q`, `includeArchived`, cursor, limit | Page<CategoryAdmin> |
| POST `/admin/categories` | catalog.manage | `{name,description?,sortOrder?}` | 201 CategoryAdmin |
| PATCH `/admin/categories/{id}` | catalog.manage | Same fields, all optional | CategoryAdmin |
| DELETE `/admin/categories/{id}` | catalog.manage | — | 204, or 409 if active products are linked |
| GET `/admin/products` | catalog.read | `q`, `categoryId`, `isAvailable`, `includeArchived`, cursor, limit | Page<ProductAdmin> |
| GET `/admin/products/{id}` | catalog.read | — | ProductAdmin |
| POST `/admin/products` | catalog.manage | ProductCreate | 201 ProductAdmin |
| PATCH `/admin/products/{id}` | catalog.manage | ProductPatch | ProductAdmin |
| PATCH `/admin/products/{id}/availability` | catalog.availability | `{isAvailable:boolean}` | ProductAdmin |
| DELETE `/admin/products/{id}` | catalog.manage | — | 204 (soft delete) |
| POST `/admin/media` | catalog.manage | multipart `file` | 201 MediaDTO |
| DELETE `/admin/media/{key}` | Same permission as upload, with reference checks | Encoded key | 204 or 409 |
| GET `/public/media/{key}` | Public | Encoded key | Published image, Content-Type/ETag |

```ts
type ProductCreate = { name: string; categoryId?: Id | null; subtitle?: string | null;
  description?: string | null; imageKey?: string | null; price: Money;
  unitsPerServing?: number | null; sortOrder?: number };
type ProductPatch = Partial<ProductCreate>;
```

New products start unavailable (false). Publish through the availability endpoint to keep permissions separate. General PATCH rejects isAvailable. `sortOrder` defaults to 0 and optional fields default to null. There is no variantId or variants array. Archived products are read-only in this MVP. Make images public only when published content references them. For unpublished previews, provide authenticated `GET /admin/media/{key}` with the upload permission and no public caching.

```http
POST /api/v1/admin/products
Content-Type: application/json
X-CSRF-Token: <token>

{
  "name":"Harumaki — 4 units",
  "subtitle":"4 units",
  "description":"Vegetable spring roll",
  "price":28000,
  "unitsPerServing":4,
  "sortOrder":2
}
```

```json
{
  "data": {
    "id":"dc341a56-2e47-4f2c-b118-08bbd59bb502",
    "categoryId":null,"name":"Harumaki — 4 units","subtitle":"4 units",
    "description":"Vegetable spring roll","imageKey":null,"imageUrl":null,
    "price":28000,"unitsPerServing":4,"isAvailable":false,"sortOrder":2,
    "createdAt":"2026-12-22T15:00:00Z","updatedAt":"2026-12-22T15:00:00Z","deletedAt":null
  }
}
```

## 6. Business hours — MVP

| Method and route | Permission | Request | Response |
|---|---|---|---|
| GET `/admin/hours/weekly` | hours.manage | — | WeeklyHoursDTO |
| PUT `/admin/hours/weekly` | hours.manage | `{days: WeeklyHoursDTO}` (seven distinct days) | WeeklyHoursDTO |
| GET `/admin/hours/exceptions` | hours.manage | `from`, `to`, cursor, limit | Page<ExceptionDTO> |
| PUT `/admin/hours/exceptions/{date}` | hours.manage | `{isClosed,intervals,reason?}` | ExceptionDTO (201 if new) |
| DELETE `/admin/hours/exceptions/{date}` | hours.manage | — | 204 |

```json
{
  "days": [
    {"dayOfWeek":1,"intervals":[]},
    {"dayOfWeek":2,"intervals":[{"opensAt":"11:00","closesAt":"14:00","closesNextDay":false},{"opensAt":"19:00","closesAt":"22:00","closesNextDay":false}]},
    {"dayOfWeek":3,"intervals":[{"opensAt":"19:00","closesAt":"22:00","closesNextDay":false}]},
    {"dayOfWeek":4,"intervals":[{"opensAt":"19:00","closesAt":"22:00","closesNextDay":false}]},
    {"dayOfWeek":5,"intervals":[{"opensAt":"19:00","closesAt":"00:30","closesNextDay":true}]},
    {"dayOfWeek":6,"intervals":[{"opensAt":"19:00","closesAt":"22:00","closesNextDay":false}]},
    {"dayOfWeek":7,"intervals":[]}
  ]
}
```

For a holiday exception, PUT `/admin/hours/exceptions/2026-12-25` with `{"isClosed":true,"intervals":[],"reason":"Christmas"}`. These hours are fictional and do not represent Orient Food's actual configuration. Validate intervals according to Models.md.

## 7. Customers — MVP

| Method and route | Permission | Request | Response |
|---|---|---|---|
| GET `/admin/customers` | customers.read | `q`, cursor, limit | Page<CustomerDTO> |
| GET `/admin/customers/{id}` | customers.read | — | CustomerDTO |
| POST `/admin/customers` | customers.manage | `{name,phoneNumber?,email?,notes?}` | 201 CustomerDTO |
| PATCH `/admin/customers/{id}` | customers.manage | Fields above, all optional | CustomerDTO |
| GET `/admin/customers/{id}/orders` | customers.read + orders.read | cursor, limit | Page<OrderSummary> |

Defer DELETE until the retention and anonymization policy is defined. Normalize phone numbers and enforce uniqueness when supplied. Orders accept a null customerId. Operators without customers.read may enter a snapshot directly without accessing the customer directory.

## 8. Orders — initial operations

| Method and route | Target permission | Request | Response |
|---|---|---|---|
| GET `/admin/orders` | orders.read | status, fulfillmentType, source, from, to, dateField, scheduledOnly, q, cursor, limit | Page<OrderSummary> |
| POST `/admin/orders` | orders.create plus orders.backdate for earlier days | OrderCreate + Idempotency-Key | 201 OrderDetail |
| GET `/admin/orders/{id}` | orders.read | — | OrderDetail |
| PATCH `/admin/orders/{id}` | orders.update plus orders.editCompleted for COMPLETED | OrderPatch + Idempotency-Key | OrderDetail |
| POST `/admin/orders/{id}/transition` | orders.transition (or orders.cancel) | `{status,expectedVersion,reason?}` + Idempotency-Key | OrderDetail |
| POST `/admin/orders/{id}/reopen` | orders.reopen (Admin/Owner) | `{expectedVersion,reason}` + Idempotency-Key | OrderDetail |
| GET `/admin/orders/{id}/history` | orders.read | cursor, limit | Page<StatusHistoryDTO> |

Set `dateField` to orderedAt (default), createdAt, scheduledAt, or completedAt. Convert inclusive local from/to dates into half-open UTC intervals. Allow repeated status parameters. Optional `orderedAt` defaults to now. Reject future dates. Earlier days require Admin or Owner and a reason. Reject client-supplied prices, totals, status, and createdAt. Create in RECEIVED with source MANUAL, WHATSAPP, PHONE, or IN_PERSON. Reserve WEB for later. Discounts require orders.discount and linking customerId requires customers.read. Optional `deliveryFee` defaults to the configured fee and is zero for pickup and dine-in. Historical orders may require audited exceptions to current hours and availability rules. Only Admin and Owner may edit COMPLETED orders or reopen them, regardless of User grants. CANCELLED orders are read-only. All roles can edit active orders. Preserve existing line snapshots and recorded payments.

```ts
type OrderCreate = {
  customerId?: Id | null; customerName: string; customerPhone?: string | null;
  fulfillmentType: FulfillmentType; source: 'MANUAL'|'WHATSAPP'|'PHONE'|'IN_PERSON';
  deliveryAddress?: string | null; notes?: string | null; scheduledAt?: DateTime | null;
  orderedAt?: DateTime; backdateReason?: string; discount?: Money; deliveryFee?: Money;
  paymentMethod?: PaymentMethod | null; paymentDueAt?: DateTime | null;
  items: { productId: Id; quantity: number; notes?: string | null }[];
};
type OrderPatch = {
  expectedVersion: number; customerId?: Id | null; customerName?: string;
  customerPhone?: string | null; deliveryAddress?: string | null; notes?: string | null;
  fulfillmentType?: FulfillmentType; scheduledAt?: DateTime | null; discount?: Money;
  deliveryFee?: Money; reason?: string;
  items?: { id?: Id; productId: Id; quantity: number; notes?: string | null }[];
};
```

During the access phase, financial fields supplied on creation require `payments.record`. PATCH items replaces the entire collection. Existing IDs must belong to the order and preserve productId, price, and name. Omit id on new lines. A change in fulfillment that invalidates OUT_FOR_DELIVERY requires atomic correction to READY, a reason, history, and orders.transition. The explicit reopening endpoint returns the order to RECEIVED, clears completedAt, and preserves payment. Require a reason for cancellation and edits to COMPLETED orders. There is no DELETE. Use versioning to protect history and idempotency.

### 8.1. Create a manual order

```http
POST /api/v1/admin/orders
Content-Type: application/json
Idempotency-Key: 126-unique-key

{"customerName":"María","fulfillmentType":"PICKUP","source":"WHATSAPP","items":[{"productId":"dc341a56-2e47-4f2c-b118-08bbd59bb501","quantity":2}]}
```

This example shows a 201 response with financial permission. The server calculates all amounts.

```json
{"data":{"id":"9bd63a6f-dade-4a3c-930e-90a02b67dc14","orderNumber":"0126","customerName":"María","customerId":null,"customerPhone":null,"deliveryAddress":null,"status":"RECEIVED","source":"WHATSAPP","fulfillmentType":"PICKUP","subtotal":30000,"discount":0,"deliveryFee":0,"total":30000,"currency":"PYG","paymentMethod":null,"paymentStatus":"PENDING","paymentDueAt":null,"paidAt":null,"paidAmount":0,"paymentReviewRequired":false,"scheduledAt":null,"orderedAt":"2026-12-22T18:00:00Z","createdAt":"2026-12-22T18:00:00Z","updatedAt":"2026-12-22T18:00:00Z","completedAt":null,"cancelledAt":null,"notes":null,"version":1,"itemCount":1,"items":[{"id":"8480c237-6749-460a-a4b0-7b91aaae2e12","productId":"dc341a56-2e47-4f2c-b118-08bbd59bb501","productName":"Harumaki — 2 units","quantity":2,"unitPrice":15000,"total":30000,"notes":null}]}}
```

### 8.2. Special operations

```http
POST /api/v1/admin/orders/{id}/reopen
Idempotency-Key: reopen-126-unique
Content-Type: application/json

{"expectedVersion":5,"reason":"Customer requested a correction"}
```

Return 200 OrderDetail (RECEIVED, completedAt null, version 6). To backdate, POST OrderCreate with `orderedAt:"2026-12-20T20:00:00Z"` and `backdateReason:"Entering an earlier order"`. User receives 403 for both actions and for PATCH on COMPLETED orders. Version conflicts return 409.

## 9. Payments on the order

| Method and route | Target permission | Request | Response |
|---|---|---|---|
| PATCH `/admin/orders/{id}/payment` | payments.record | `{expectedVersion,paymentMethod?,paymentDueAt?}` + Idempotency-Key | OrderDetail |
| POST `/admin/orders/{id}/payment/confirm` | payments.record | `{expectedVersion,paymentMethod}` + Idempotency-Key | OrderDetail |
| POST `/admin/orders/{id}/payment/reconcile` | Admin/Owner + payments.record | `{expectedVersion,paidAmount,paymentMethod,paidAt,reason}` + Idempotency-Key | OrderDetail |

Before collection, PATCH can change the method and deadline only. Status and amount are read-only. Confirmation records the current full amount and current paidAt on the server only for noncanceled orders without prior receipts. Financial edits on COMPLETED orders require Admin or Owner under the completed-order rule. Reconciliation is an exceptional manual operation, including for paid cancellations. Require a reason and validate amount and date. It moves no money. Normal confirmation neither creates a transaction nor accepts an arbitrary amount. Use configured methods. Derive `paymentStatus` and `paymentReviewRequired` according to Models.md. Exclude refund and partial payment endpoints.

```http
POST /api/v1/admin/orders/{id}/payment/confirm
Idempotency-Key: payment-126-unique
Content-Type: application/json

{"expectedVersion":2,"paymentMethod":"BANK_TRANSFER"}
```

Return 200 OrderDetail with `paymentStatus: "PAID"`, `paidAmount: 30000`, `paidAt` set to server time, and version 3. If the total later changes to 45000, paidAmount stays at 30000, status becomes PENDING or OVERDUE, and paymentReviewRequired becomes true. A second confirmation returns 409 PAYMENT_CONFLICT without overwriting the receipt. Reports preserve the snapshot until audited reconciliation.

## 10. Dashboard and reports — initial operations

| Method and route | Target permission | Parameters | Response |
|---|---|---|---|
| GET `/admin/dashboard/orders` | orders.read | Local date (defaults to today) | `{date,countsByStatus,activeCount,receivedCount}` |
| GET `/admin/reports/finance` | finance.read + financeReports | from,to (local dates, maximum 366 days) | FinanceReportDTO |
| GET `/admin/audit` | audit.read | from,to,action,resourceType,resourceId,cursor,limit | Page<AuditDTO> |
| GET `/admin/reports/finance/export` | finance.read + reports.export | from,to | CSV (later phase) |

```ts
type FinanceReportDTO = {
  currency: string; timezone: string; from: string; to: string;
  completedSales: Money; receipts: Money; completedOrders: number; cancelledOrders: number;
  averageTicket: Money | null;
  daily: {date:string; completedSales:Money; receipts:Money}[];
  byPaymentMethod: {method:PaymentMethod; receipts:Money}[];
  currentOutstanding: Money; currentOverdue: Money; paymentReviewCount: number;
};
```

Group sales by current completedAt and collections by current paidAt and paidAmount, including paid cancellations flagged for review. currentOutstanding, currentOverdue, and paymentReviewCount describe all orders as they stand now. They cannot reconstruct historical balances at a cutoff. Exclude canceled orders from balances. Corrections and reopening may change past reports. The audit log preserves events but cannot replace accounting. Show zero for days without activity and null averageTicket when no orders were completed. Require authorization for financial metrics. Protect future exports against formula injection.

## 11. Future direct website orders (outside the MVP)

Enable POST `/public/orders` only after implementation with both storefrontOrdering and directWebOrders flags, rate limiting, bot protection, idempotency, and validation of hours, availability, and fulfillment. Accept customerName, customerPhone, fulfillmentType, deliveryAddress?, notes?, scheduledAt?, and items [{productId,quantity,notes?}]. Reject price, discount, status, source, and role. Return 201 `{"data":{"orderNumber":"0126","status":"PENDING_CONFIRMATION","total":56000,"currency":"PYG"}}`. Never expose personal details, internal IDs, or an enumerable GET endpoint. Staff confirm orders. Add PENDING_CONFIRMATION only in that increment. It is absent from the current enum. Validate quotation and consent policies and future channel authentication. WhatsApp Cloud API and AI have no endpoints in this version.

## 12. Operations and contracts

GET `/healthz` returns `200 {"status":"ok"}` or 503 without internal details. Restrict readiness checks to authenticated operators using infrastructure tooling outside the public API. Generate OpenAPI 3.1 from Zod schemas and publish it as a versioned website artifact. Protect administrative documentation in production with authentication. API v1 supports additive changes. Breaking changes require a new version and migration window. Examples are proposals and have yet to be executed. Write contract tests, endpoint authorization tests, and error examples before frontend integration.
