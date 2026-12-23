# Restaurant Management System — Models

**Version 0.4** · Proposed logical model · [Functionalities](Functionalities.md) · [API](API.md)

## 1. Conventions

Each instance has one database and one physical restaurant. There is no `Tenant`, `tenantId`, `ProductVariant`, `variantId`, parent product, or WhatsApp or AI entity. `Restaurant` and settings are singletons with fixed key `1`. The server generates UUIDs for other IDs. `?` marks a nullable field. Event timestamps use RFC 3339 in UTC (`2026-12-22T15:00:00Z`). Calendar dates (`YYYY-MM-DD`) and times (`HH:mm`) use the restaurant's stored IANA time zone. Weekdays follow ISO 8601 (1–7). D1 uses SQLite. Store UUIDs, dates, and enums as `TEXT`, booleans (0/1), money, and versions as `INTEGER`, and coordinates as `REAL`. Use checks, foreign keys, indexes, and boundary validation. Represent money as nonnegative integers in ISO 4217 minor units (whole PYG). Validate JavaScript safe integers and business limits. Never use floating-point monetary calculations. Use camelCase in the API and snake_case in SQL. Server fields are read-only in write contracts unless explicitly stated otherwise.

![Entity relationship diagram](assets/erd.svg)

## 2. Types and enums

```ts
type UserRole = 'OWNER' | 'ADMIN' | 'USER';
type OrderStatus = 'RECEIVED' | 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED' | 'CANCELLED';
type FulfillmentType = 'PICKUP' | 'DELIVERY' | 'DINE_IN';
type OrderSource = 'MANUAL' | 'WEB' | 'WHATSAPP' | 'PHONE' | 'IN_PERSON';
type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'CREDIT_CARD' | 'DEBIT_CARD' | 'OTHER';
type PaymentStatus = 'PENDING' | 'OVERDUE' | 'PAID';
type ActorType = 'USER' | 'SYSTEM';
type TimeInterval = { opensAt: string; closesAt: string; closesNextDay: boolean };
type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
```

Serialize enums as strings except Weekday. The frontend may map Weekday to localized labels. Defer the AI actor until implementation.

## 3. Restaurant (restaurant)

| Field | Type | Rule |
|---|---|---|
| id | 1 | Singleton |
| name | string | Required |
| phoneNumber, email, address | string? | Public contact details |
| latitude, longitude | number? | Valid pair or both null |
| timezone | string | IANA, e.g. America/Asuncion |
| currency | string | ISO 4217, e.g. PYG |
| locale | string | BCP 47, e.g. es-PY |
| createdAt, updatedAt | datetime | Server-generated |

Currency is immutable after the first order. Validate longitude in [-180,180] and latitude in [-90,90].

## 4. RestaurantSettings (restaurant_settings)

| Field | Type | Rule |
|---|---|---|
| id | 1 | Singleton |
| acceptsOrders | boolean | Pauses new orders |
| minimumOrderAmount | integer? | Null means no minimum. Apply to subtotal less discount, excluding delivery |
| defaultPreparationTimeMinutes | integer | Positive |
| deliveryFee | integer | Default delivery fee |
| acceptedPaymentMethods | PaymentMethod[] | Nonempty, validated JSON |
| updatedAt | datetime | Server-generated |

Flags define fulfillment options and scheduling to keep a single source of truth. Apply zero fees outside DELIVERY. Per-order adjustments are proposed. The payment deadline policy remains open.

## 5. FeatureFlag (feature_flags) — access phase

| Field | Type | Rule |
|---|---|---|
| key | string | PK, fixed set defined in code |
| enabled | boolean | Editable only by Owner |
| updatedByUserId | UUID? | FK User (null for seed) |
| updatedAt | datetime | Server-generated |

See [Functionalities](Functionalities.md#12-feature-flags-owner--later-phase) for keys and defaults. Enable `directWebOrders` only after implementation. Enforce permissions and domain rules independently of flags. Seed idempotently without overwriting existing values.

## 6. Public website (no visual configuration entity)

Keep `WebsiteSettings` and branding fields out of the database. Each customer's website repository owns layout, logo, cover image, copy, and social links. Public contracts expose only the operational profile, menu, product images, and hours. Integration is deferred.

## 7. User and UserPermission — access phase

| User (`users`) | Type | Rule |
|---|---|---|
| id | UUID | PK |
| authSubject | string | Unique authentication system ID |
| name | string | Required |
| email | string | Unique, normalized |
| role | UserRole | OWNER/ADMIN/USER |
| isActive | boolean | Logical deactivation |
| lastLoginAt | datetime? | Server-generated |
| createdAt, updatedAt | datetime | Server-generated |

Better Auth manages identities, credentials, and sessions in its own tables (user/account/session/verification, depending on version). `User` is the domain authorization profile linked by authSubject. Avoid physical table name collisions by using a name such as `staff_users`. Confirm the D1 schema and adapter before migration. Never duplicate credentials. Each token expires after seven days. Login creates an independent session, logout revokes the current one, and deactivation or reset revokes all sessions. Before the user module is available, use a SYSTEM actor in the private environment with null human authorship or a reference to an operator authenticated at the perimeter. Never simulate an authenticated USER in production. Exclude `authSubject` from public user DTOs. Never store plaintext passwords or tokens. Prevent deactivation of the last Owner, including under concurrency. Admin cannot change Owner or Admin accounts or expand access.

| UserPermission (`user_permissions`) | Type | Rule |
|---|---|---|
| userId | UUID | FK User |
| permissionKey | string | Allowed set for USER |
| grantedByUserId | UUID | FK User, authorized Owner |
| createdAt | datetime | Server-generated |

Use a composite primary key (`userId`, `permissionKey`). Store only additional USER grants. Keep role rights in code. Revoke grants when roles change. Avoid duplicating effective permissions. Record grants and revocations in AuditLog.

## 8. Category (categories)

| Field | Type |
|---|---|
| id | UUID |
| name | string |
| description | string? |
| sortOrder | integer |
| createdAt, updatedAt | datetime |
| deletedAt | datetime? |

Sort by sortOrder with ID as the tiebreaker. Archive a category only when no active product references it. Hide archived categories from the website. Normalized uniqueness for active names is proposed.

## 9. Product (products)

| Field | Type | Rule |
|---|---|---|
| id | UUID | PK |
| categoryId | UUID? | FK to active Category |
| name | string | Required |
| subtitle | string? | For example, 5 units |
| description | string? | Plain text |
| imageKey | string? | FK MediaAsset |
| price | integer | >= 0 in restaurant currency |
| unitsPerServing | integer? | > 0 or null |
| isAvailable | boolean | Manual availability |
| sortOrder | integer | >= 0 |
| createdAt, updatedAt | datetime | Server-generated |
| deletedAt | datetime? | Soft delete |

Avoid a generic `amount`. Use `price` for price, `unitsPerServing` for serving size, and `OrderItem.quantity` for the requested quantity. The MVP excludes inventory. Similar names are allowed. A combo is an independent product. Options for the same dish have no relationship.

![Products without variants](assets/products.svg)

```json
[
  {"id":"dc341a56-2e47-4f2c-b118-08bbd59bb501","name":"Harumaki — 2 units","price":15000,"unitsPerServing":2,"isAvailable":true},
  {"id":"dc341a56-2e47-4f2c-b118-08bbd59bb502","name":"Harumaki — 4 units","price":28000,"unitsPerServing":4,"isAvailable":true},
  {"id":"dc341a56-2e47-4f2c-b118-08bbd59bb503","name":"Harumaki — 6 units","price":40000,"unitsPerServing":6,"isAvailable":true}
]
```

This partial example omits some DTO fields. Ordering `quantity: 2` of the four-unit Harumaki product gives two servings, eight units in total. The customer pays twice the listed price.

## 10. MediaAsset (media_assets)

| Field | Type |
|---|---|
| key | string (PK) |
| contentType | string |
| sizeBytes | integer |
| createdByUserId | UUID? |
| createdAt | datetime |

Store metadata in D1 and bytes in R2. Products reference key through foreign keys. Generate random keys without client-supplied paths. Check references before deleting objects, compensate for partial D1/R2 failures, and clean up orphans in a safe task. Do not persist public URLs as the source of truth.

## 11. BusinessHours and BusinessHourException

| BusinessHourInterval (`business_hour_intervals`) | Type |
|---|---|
| id | UUID |
| dayOfWeek | Weekday |
| opensAt, closesAt | HH:mm |
| closesNextDay | boolean |

Zero intervals means closed. This version rejects identical opening and closing times. Require `closesAt > opensAt` for same-day closing and `closesAt < opensAt` for overnight hours. Check the weekly schedule for overlaps, including the Sunday-to-Monday boundary.

| BusinessHourException (`business_hour_exceptions`) | Type |
|---|---|
| id | UUID |
| date | LocalDate (unique) |
| isClosed | boolean |
| reason | string? |
| createdAt, updatedAt | datetime |

| ExceptionInterval (`business_hour_exception_intervals`) | Type |
|---|---|
| id | UUID |
| exceptionId | UUID (FK) |
| opensAt, closesAt | HH:mm |
| closesNextDay | boolean |

A closed exception has no intervals. An open exception has at least one. Exceptions replace the local date's schedule, including intervals carried over from the previous day. Without an exception, include the previous night's spillover. Validate overlaps. The API groups intervals into seven objects. The relational table uses one row per interval. Update the set atomically. Scheduling slots and capacity come later.

## 12. Customer (customers)

| Field | Type |
|---|---|
| id | UUID |
| name | string |
| phoneNumber | string? |
| email | string? |
| notes | string? |
| createdAt, updatedAt | datetime |

Create a partial unique index on normalized non-null phone numbers. Preserve records linked to orders until an anonymization policy exists. The API never exposes customer data to visitors. Customer is optional on Order.

## 13. Order (orders)

| Field | Type | Rule |
|---|---|---|
| id | UUID | PK |
| orderNumber | string | Unique and immutable per instance |
| customerId | UUID? | FK Customer |
| customerName | string | Required snapshot |
| customerPhone | string? | Snapshot |
| deliveryAddress | string? | Required for DELIVERY |
| status | OrderStatus | State machine |
| fulfillmentType | FulfillmentType | Fulfillment option |
| source | OrderSource | Declared source |
| subtotal | integer | Sum of line totals |
| discount | integer | 0..subtotal |
| deliveryFee | integer | Zero unless DELIVERY |
| total | integer | subtotal - discount + deliveryFee |
| currency | string | ISO 4217 snapshot |
| paymentMethod | PaymentMethod? | Null until supplied |
| paymentDueAt | datetime? | Deadline. Null never becomes overdue |
| paidAt | datetime? | Recorded collection date |
| paidAmount | integer | Default 0. Proposed snapshot of actual collections for paid order edits |
| notes | string? | Notes |
| orderedAt | datetime | Business date. Earlier days require Admin or Owner and a reason |
| scheduledAt | datetime? | Scheduled time |
| completedAt | datetime? | Latest active completion, null after reopening |
| cancelledAt | datetime? | Cancellation |
| createdByUserId | UUID? | FK User when available, null for SYSTEM |
| version | integer | Starts at 1 and increments on mutations |
| createdAt, updatedAt | datetime | Server-generated, cannot be backdated |

`items`, `paymentStatus`, and `paymentReviewRequired` are API projections. Do not duplicate them as columns or create a Payment table. Generate order numbers atomically. Avoid unprotected MAX()+1. Create orders in RECEIVED. Active orders are editable at any stage. Only Admin and Owner may edit COMPLETED orders or reopen them to RECEIVED with a reason, clearing completedAt. CANCELLED is terminal. `orderedAt` defaults to now and cannot be in the future. Interpret past dates in the restaurant's time zone. A backdated schedule can represent a past event. Preserve audit timestamps. Historical completion and payment dates require a dedicated workflow. Never infer them from orderedAt.

## 14. OrderItem (order_items)

| Field | Type |
|---|---|
| id | UUID |
| orderId | UUID (FK Order) |
| productId | UUID (FK Product, soft-deleted products allowed in history) |
| productName | string (snapshot) |
| quantity | integer > 0 (servings) |
| unitPrice | integer >= 0 (snapshot) |
| total | integer (quantity × unitPrice) |
| notes | string? |

Preserve names and prices after product edits or archiving. In permitted edits, quantity changes on existing lines use the original price. New lines require the current price and an active, available product unless an audited historical exception applies. Only the backend calculates totals. Changes to paid orders preserve the financial snapshot. Discrepancies require review. Only Admin and Owner may edit completed orders.

## 14.1. OrderTotalHistory (order_total_history)

| Field | Type |
|---|---|
| id | UUID |
| orderId | UUID (FK) |
| total | integer |
| orderVersion | integer |
| effectiveAt | datetime |
| changedByUserId | UUID? |

Append a snapshot at creation and whenever the total changes, in the same commit as the change. Use the index (order_id,effective_at,order_version). This append-only history supports auditing but does not provide complete historical reports. Keep status history and the audit log separately.

## 15. OrderStatusHistory (order_status_history)

| Field | Type |
|---|---|
| id | UUID |
| orderId | UUID (FK) |
| previousStatus | OrderStatus? (null on creation) |
| newStatus | OrderStatus |
| changedByUserId | UUID? (FK) |
| actorType | ActorType |
| reason | string? |
| createdAt | datetime |

Append only. Commit the transition and history atomically. Require a reason for cancellation, reopening, and fulfillment or status corrections.

## 16. Payment on Order (no separate entity)

`paymentMethod` and `paymentStatus` are the primary business fields. `paymentDueAt`, `paidAt`, and `paidAmount` support status calculation and preserve actual collections. Require paidAmount >= 0. Positive amounts require a method and paidAt. Reject future paidAt values. A zero total may be PAID without a receipt.

Derive status using the server clock. Overpayment remains PAID and requires review of the excess.

```ts
function paymentStatus(order: Order, now: Date): PaymentStatus {
  if (order.paidAmount >= order.total && (order.paidAt !== null || order.total === 0)) return 'PAID';
  if (order.paymentDueAt && new Date(order.paymentDueAt) < now) return 'OVERDUE';
  return 'PENDING';
}
```

Set `paymentReviewRequired` when (paidAt != null and paidAmount != total) or (status is CANCELLED and paidAmount > 0). Exclude canceled orders from receivables. For all others, the outstanding balance is max(total - paidAmount, 0). Confirm payment only once. Never overwrite a receipt with another confirmation. Admin or Owner manually reconciles adjustments with a reason and before/after snapshots in AuditLog. Actual refunds occur outside the system. Clear paidAt if reconciliation reduces collections to zero. If the amount stays positive, record the supplied effective date, which cannot be in the future. Exclude partial transactions and automatic refunds. Reports use current snapshots without a historical cash ledger. This policy awaits approval.

## 17. AuditLog (audit_logs)

| Field | Type |
|---|---|
| id | UUID |
| actorType | ActorType |
| actorUserId | UUID? |
| action | string |
| resourceType | string |
| resourceId | string? |
| changes | JSON? (allowlisted fields with redactions) |
| reason | string? |
| requestId | string |
| createdAt | datetime |

Append only. Never log credentials, tokens, card data, or unnecessary personal information. Commit critical mutations and audit records atomically. Retention remains open.

## 18. IdempotencyRecord and OrderCounter

| IdempotencyRecord (`idempotency_records`) | Type |
|---|---|
| scope | string (action + actor or channel identity) |
| key | string (client key) |
| requestHash | string (canonical payload) |
| resourceId | string? |
| responseStatus | integer |
| responseBody | JSON (minimal protected response) |
| createdAt, expiresAt | datetime |

Use primary key (scope,key). Repeating the same payload returns the original result. A different payload returns 409. The proposed TTL is 24 hours, with longer retention for payments if necessary. Recheck current authorization before replay. Never store responses containing secrets. Plan cleanup. Commit the idempotency record, write, and history atomically.

`order_counters` uses a fixed key (1) and a positive integer `next_number`. Implement atomic SQL generation and enforce `orderNumber` uniqueness. Gaps are acceptable.

## 19. Relationships and indexes

- Category 1:N Product, Customer 0/1:N Order, Order 1:N OrderItem, OrderTotalHistory, and OrderStatusHistory, Product 1:N OrderItem, User 1:N UserPermission and authorship records (access phase), Exception 1:N ExceptionInterval, and MediaAsset 1:N Product.
- Index products on (category_id, deleted_at, sort_order), orders on (status, ordered_at), (created_at), (scheduled_at), (completed_at), (paid_at), (payment_due_at), and (customer_id, ordered_at), history on (order_id, created_at/effective_at), audit on (created_at, action), and idempotency on (expires_at). Index foreign keys.
- Use restrictive foreign keys for history. Cascade only to disposable configuration children. Validate constraints and migrations in real D1. Test atomicity of versioned edits, reopening, payment and reconciliation, and idempotency. Do not assume interactive transactions.

## 20. DTOs and storage

Public DTOs project domain data without serializing tables directly. `ProductPublic` exposes `imageUrl` instead of `imageKey` and excludes archived data. `OrderSummary` serves the Kanban view. `OrderDetail` includes items and derived financial status according to authorization. Payment details require separate permission in the access phase. See [API](API.md) for contracts and examples. Future WhatsApp, AI, inventory, and branch models fall outside the initial schema.
