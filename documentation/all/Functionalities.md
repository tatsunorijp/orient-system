# Restaurant Management System — Functionalities

**Version 0.4** · Proposed requirements · [Product overview](Product.md)

**MVP** denotes the first operational release. **Later** indicates a subsequent increment. **Future** falls outside the initial scope. These requirements describe behavior. Screen designs remain open.

## 1. Authentication and access control — later phase

Develop features locally or in private staging first. From the start, pass an actor context to every action and check it through an authorization policy interface. Never trust client-supplied roles. Allow a fixed-actor development adapter only in explicitly nonproduction environments. A remote pilot without Better Auth requires a private perimeter such as Cloudflare Access protecting both the Manager and administrative API. Otherwise, keep it offline. Complete the access phase before public administrative release.

Use Better Auth for email and password login. Disable public registration and provision the initial Owner securely. Opaque sessions last seven days from login, with no automatic extension proposed for the MVP. Each login creates a new token. Sessions on other devices stay valid until expiration or explicit revocation. Logout revokes the current session on the server. Deactivation and recovery revoke all sessions. Use HttpOnly, Secure cookies. Never store tokens in localStorage. Defer MFA and automated email.

For manual recovery, verify identity outside the system. Use a single-use reset or temporary credential with a mandatory change, short expiration, auditing, and revocation. Never retrieve the previous password. Provide a protected procedure for recovering the last Owner. Avoid insecure interim flows.

### 1.1. Target roles and permissions

![Access hierarchy](assets/access-control.svg)

The Owner has full access, including flags, administrators, and permissions. An Admin runs all operations and manages only Users, with no Owner-only controls. A User has basic active-order rights and additional permissions granted by the Owner. The matrix is proposed except for the owner-confirmed restrictions on completed orders, reopening, and backdating.

| Permission key | Owner | Admin | Default User | Grantable to User |
|---|:---:|:---:|:---:|:---:|
| `features.manage`, `access.manage`, `admins.manage` | ✓ | — | — | No |
| `users.manage` | ✓ | ✓ | — | No |
| `restaurant.manage`, `hours.manage` | ✓ | ✓ | — | Yes |
| `catalog.read` | ✓ | ✓ | ✓ | Yes |
| `catalog.manage`, `catalog.availability` | ✓ | ✓ | — | Yes |
| `orders.read`, `orders.create`, `orders.update`, `orders.transition` | ✓ | ✓ | ✓ | Yes |
| `orders.editCompleted`, `orders.reopen`, `orders.backdate` | ✓ | ✓ | — | **No** |
| `orders.cancel`, `orders.discount` | ✓ | ✓ | — | Yes (proposed) |
| `customers.read`, `customers.manage` | ✓ | ✓ | — | Yes |
| `payments.read`, `payments.record` | ✓ | ✓ | — | Yes |
| `finance.read`, `audit.read`, `reports.export` | ✓ | ✓ | — | Yes (export deferred) |

User grants are additive. Individual denials and custom roles are out of scope. Mutations require read access. `orders.read` includes data needed to fulfill orders but excludes the full customer directory and protected financial details. Payment confirmation and discount editing require separate permissions from operational editing. Prevent privilege escalation, Admin changes to administrators, and removal of the last Owner. Enforce authorization on the server. Access changes apply on the next request.

### 1.2. Feature flags (Owner) — later phase

Only the Owner can change flags. Disabling a module preserves its data. Until a flag dashboard exists, use fixed internal defaults and simple operational settings. Enforce permissions independently of flags.

| Flag | Proposed default | Effect |
|---|---|---|
| `storefrontOrdering` | true | Link and cart once the website adopts the contract |
| `delivery`, `pickup` | true | Fulfillment options for new orders |
| `dineIn` | false | On-site dining |
| `scheduledOrders` | true | New scheduled orders |
| `financeReports` | true | Financial reports |
| `directWebOrders` | false | Enable only after future implementation |

`acceptsOrders` pauses new orders while allowing existing ones to finish. Keep login, auditing, and essential functions enabled. Preserve the Owner's access to flag settings.

## 2. Administrative panel and dashboard (MVP)

![Dashboard concept](assets/dashboard.svg)

Show active orders, orders received today, completed sales, and amounts collected. Financial indicators require `finance.read` and the flag. Navigation follows permissions and includes Dashboard, Orders, Products, Categories, Customers, Finance, Hours, Users, and Settings. Orient Food initially prefers Spanish. Support responsive layouts, keyboard navigation, visible focus, adequate contrast, and clear error messages.

## 3. Products and categories (MVP)

**FR-CAT-01** — List, search, sort, create, edit, and archive categories. Before deleting a category with active products, reassign them or remove the association. Categories are configurable records rather than enum values.

**FR-PROD-01** — Support CRUD with name, optional subtitle, optional description, image, price, optional units per serving, optional category, sort order, availability, and timestamps. New products remain unavailable until explicitly published. Use soft deletion to preserve history.

**FR-PROD-02** — Toggle availability quickly without changing other fields. The public menu shows unavailable products without an order button and hides archived products. The backend validates prices and availability when orders are created or edited.

**FR-PROD-03** — Each sale option is a separate product. Harumaki portions of 2, 4, and 6 units are three records without variantId or a parent product. Combos are regular products with their own names, descriptions, and prices. The MVP excludes automatic inventory and combo breakdown.

**FR-PROD-04** — Validate JPEG, PNG, and WebP uploads on the server with a proposed initial limit of 5 MiB. Generate keys and public image URLs in the backend. Use a dedicated R2 bucket per instance. Preserve referenced files. Allow previews and replacements while retaining the previous reference until save.

![Example of independent product records](assets/products.svg)

## 4. Hours and operations (MVP)

![Business hours editor concept](assets/hours.svg)

- Configure zero or more intervals per weekday using ISO 8601 numbering from Monday (1) to Sunday (7). No intervals means closed. Support overnight hours via `closesNextDay`. Reject overlaps, including across adjacent days.
- Local date exceptions for holidays, days off, or special openings replace the entire schedule for that date, including early hours carried over from the previous day. Exception intervals may cross midnight. An explicit exception on the next date takes precedence.
- Configure pauses on new orders, pickup, delivery, dine-in, scheduling, a default delivery fee, a minimum order amount, and estimated preparation time. Per-order fee adjustments are proposed. Zone and distance pricing come later.
- Separate business hours from scheduling availability. Outside business hours, visitors may browse and build an order. Accept immediate orders only during authorized windows. A person always confirms orders in the initial WhatsApp workflow. Scheduled orders require a future date and an allowed time. Capacity-limited slots such as Christmas events come later. In the MVP, staff can manually confirm bookings within configured windows without automatic capacity management.

## 5. Operational profile and public website

The Manager controls the restaurant's name, contact details, address, time zone, language, initial currency, and operating rules. Each customer's website code and assets define its logo, cover image, colors, layout, copy, social links, and SEO. There is no WebsiteSettings, visual editor, or mandatory template. Product images remain dynamic in R2. Currency changes after the first order require an explicit migration.

![Custom websites](assets/storefront.svg)

Website integration is deferred. The public contract will expose the catalog, availability, hours, and operational data. The current website remains independent. Its existing WhatsApp link does not create an order automatically. Other sites can choose their own layout, checkout, and stack.

## 6. Orders — initial operations

**FR-ORD-01** — Create manual orders directly in RECEIVED. Include active products, positive quantities, customer name, fulfillment type, source, notes, and optional scheduling. The backend computes amounts and validates new lines, availability, operating rules, and the minimum. Arbitrary prices and automatic inventory are excluded. Per-order discounts and variable fees are proposed. Discounts require separate permission.

Only Admin and Owner can supply `orderedAt` for a previous local day and must provide a reason. Keep `createdAt` at the actual entry time. Current hours, pauses, and availability must not invalidate a previously accepted historical order. Audit the exception and use current prices by default. Never invent past prices. Explicit historical price corrections require a later specification.

**FR-ORD-02** — All roles may edit active orders at any stage, including PREPARING, READY, and OUT_FOR_DELIVERY. Only Admin and Owner may correct COMPLETED orders without reopening them. CANCELLED is proposed as terminal. Preserve name and price snapshots on existing lines. New lines use the current catalog and require availability. Quantity changes on existing lines retain the price and do not require current availability. Keep fulfillment type and address consistent.

If a paid order's total changes, retain the amount collected and flag the discrepancy. Keep the payment and allow item editing without financial permission (section 8). A generic PATCH cannot change status, number, payment, or system timestamps. Record change history and require a reason when editing COMPLETED orders. Never delete orders.

**FR-ORD-03** — The Kanban columns are Received, Preparing, Ready, Out for delivery, and Completed. Provide a separate filter for canceled orders. Support dragging and accessible buttons. Validate transitions on the server.

![Order states and reopening](assets/order-status.svg)

| Current state | Allowed destinations |
|---|---|
| RECEIVED | PREPARING, CANCELLED |
| PREPARING | READY, CANCELLED |
| READY | OUT_FOR_DELIVERY (DELIVERY), COMPLETED (PICKUP/DINE_IN), CANCELLED |
| OUT_FOR_DELIVERY | COMPLETED, CANCELLED |
| COMPLETED | RECEIVED (explicit reopening by Admin or Owner only, with a reason) |
| CANCELLED | None |

The proposed reopening action returns the order to RECEIVED, preserves items and payment, and clears the current `completedAt`. History retains the previous completion. The next completion gets a new timestamp. Reopening neither cancels nor refunds the order. Cancellation requires permission and a reason. Flag paid cancellations for financial review. Ordinary backward transitions are prohibited. If fulfillment changes from DELIVERY to PICKUP during OUT_FOR_DELIVERY, a proposed explicit audited operation must return the order to READY to avoid an invalid combination. Completion is allowed before payment.

**FR-ORD-04** — Support filtering by local order date (`orderedAt`), entry date (`createdAt`), scheduled date, completion, status, fulfillment type, and search. Start with polling. Use optimistic locking via `version`, unique numbering per instance, idempotency, and history for critical mutations.

## 7. Customers (MVP)

Register and search customers by name and normalized phone number (E.164 when possible). Support optional email, history, and notes. Orders may exist without a permanent customer record. Preserve historical snapshots of name, phone, and address. Visitors need no account. Avoid phone duplicates and audit corrections. Deleting or anonymizing personal data requires a dedicated retention workflow to be defined under applicable obligations.

## 8. Payments and finance — initial operations

Record payment manually on the order. Exclude a separate Payment entity, multiple methods per order, card processing, and partial payments. The main fields are `paymentMethod` (CASH, BANK_TRANSFER, CREDIT_CARD, DEBIT_CARD, OTHER, or null until specified) and `paymentStatus` (PENDING, OVERDUE, PAID). Supporting fields are `paymentDueAt` and `paidAt`. The proposed `paidAmount` preserves actual collections when totals change.

A null deadline never causes overdue status. The default deadline policy is open. The backend calculates status and prevents direct editing. Use PAID when collections cover the total, with review for excess amounts. Use OVERDUE for an outstanding balance past its deadline and PENDING otherwise. Zero-total orders may be PAID without a receipt. Configure accepted methods. Never store card data.

Payment confirmation records the method, current full amount, and effective date. Audit it and make it idempotent. After editing a paid order, preserve paidAmount and paidAt. Set `paymentReviewRequired` when collections differ from the total or when an order with collections is canceled. Handle this as a manual exception. Partial payments remain unsupported. Never overwrite a previous receipt with a second confirmation.

After verifying extra payment or reimbursement outside the system, Owner or Admin records a manual correction or reconciliation with a reason and the amount actually retained. The MVP excludes automatic refunds, a transaction ledger, and detailed refund reporting. Audited reconciliation can change the financial snapshot while preserving earlier values in history. This policy awaits validation.

![Financial report](assets/finance.svg)

Basic reports show completed sales by completedAt, collections by paidAt and paidAmount, orders by orderedAt, current outstanding and overdue balances on noncanceled orders, average order value, and payment method distribution. Review discrepancies and paid cancellations separately. Historical figures reflect corrections to the current snapshot. Historical balances at a cutoff date and a net cash ledger require a complete financial event model. Reopening removes an order from completed sales until completion recurs. History preserves earlier events. Keep sales and cash collected distinct. Exports, expenses, and profit come later.

## 9. Auditing and administration (MVP)

Audit critical actions from the start, including products, availability, hours, orders, payments, and corrections. Add roles, permissions, and flags when delivered. Record actor, action, object, time, minimal context, and reason when required. Keep passwords, tokens, and conversations out of audit logs. Once access control ships, require `audit.read` for administrative queries. Platform operators use separate infrastructure tools without a global Owner account.

## 10. Later work and deferred integrations

Direct website orders will require full backend validation, idempotency, spam protection, an initial PENDING_CONFIRMATION state, and human confirmation. The first extension excludes online payment. A public status API must never expose orders through enumerable IDs. Design any lookup token separately.

Defer the WhatsApp and AI integration, including the Meta API, webhooks, queues, conversations, AI models, credentials, flags, and automation. Preserve WHATSAPP as a manual order source and internal use case interfaces for future integration. Future AI should query the menu and hours, create a draft, and request approval. It must never decide prices or availability independently. A later specification should address Meta policies, eligibility, consent, costs, deduplication, and human handoff. Integration will likely require new adapters, entities, and endpoints while preserving core rules.

[Product](Product.md) · [Models](Models.md) · [API](API.md) · [Architecture](Architecture.md)
