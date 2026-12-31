# BE-04 — Products API

Status: active implementation specification. The Catalog schema, product contracts, pure configuration rules, category operations and durable write executor already exist. Implement the five administrative product operations only. Read [Models](Models.md), [Contracts](Contracts.md), and the permanent [persistence](../../documents/004-catalog-persistence.md) and [idempotency](../../documents/005-idempotency.md) decisions. Do not derive new product requirements from an old UI prototype.

## 1. HTTP boundary

All paths below are relative to /api/v1. Use the existing protected Manager middleware, verified actor, no-store, request IDs, credentialed CORS, origin policy and error envelope. All active roles can read full administrative product DTOs, including purchase price. Only owner/admin may write. The pending platform-owner policy does not change these permissions.

| Method | Path                | Input                            | Success              |
| ------ | ------------------- | -------------------------------- | -------------------- |
| GET    | /admin/products     | productsQuery                    | 200 productsResponse |
| GET    | /admin/products/:id | canonical catalog UUID, no query | 200 productResponse  |
| POST   | /admin/products     | createProductInput, no query     | 201 productResponse  |
| PATCH  | /admin/products/:id | updateProductInput, no query     | 200 productResponse  |
| DELETE | /admin/products/:id | deleteQuery, no body             | 204 empty            |

Require Idempotency-Key on all three mutations and only opt those exact method/path pairs into keyed preflight, as for categories. Reuse canonical UUID parsing, duplicate query rejection and strict schema validation. Do not coerce JSON values. Keep the 8192-byte JSON body limit; verify that the actual supported inputs and transport contract fit, and return the existing size error when exceeded. Do not raise limits silently. Register exactly these five new operations in the existing OpenAPI document with the correct input/output schemas, status, role, refinements and error responses. Preserve all existing operations.

### Nested JSON safety

The existing category duplicate-field scanner explicitly assumes flat objects. Product menu and inventory are nested. Reject duplicate decoded property names **within each object**, including escaped-equivalent names, before their meaning is lost to parsing/canonicalization. The same field name in different objects (e.g. menu.isEnabled and inventory.isEnabled) is valid. Keep a bounded, tested parser/scanner for valid JSON text; do not use a global set or attempt to identify JSON nesting inside string values. Preserve invalid-JSON versus validation-error behavior, existing body/depth limits and category regressions. Reuse narrowly if appropriate; do not replace unrelated HTTP infrastructure.

Use existing error codes and safe status mapping. NOT_FOUND for missing/deleted target; VERSION_CONFLICT for stale entity version; VALIDATION_ERROR for invalid input/merged state or invalid category reference at initial validation; CATALOG_CONFLICT for a changed relevant reference/order dependency when the guarded plan can establish it. These mappings are proposed engineering defaults consistent with the existing category/Executor contract; verify the actual adapters, and document any necessary adjustment. Generalize the existing VERSION_CONFLICT message from category-specific wording to resource-neutral wording if needed, preserving status/code and compatibility. Do not turn an unknown provider or postcondition failure into an invented conflict. Never return raw SQL, parameters, stack or provider text.

## 2. Read behavior

Reuse productsQuery and ProductDTO. q is optional name-only normalized literal substring (existing product name schema: trimmed, nonblank normalized key, maximum 100 UTF-16 units; valid empty search is omission). Preserve original display name. Bind instr(normalized_name, ?) rather than LIKE pattern interpolation. Description/subtitle are not searched. Product names may repeat, including normalized equivalents.

Category filter: omitted = all; UUID = exact active assignment; uncategorized = category_id IS NULL. Reject invalid filter values and duplicate/unknown query keys. A syntactically valid UUID without matching active products can return an empty page. All supplied filters combine with AND.

| status       | Predicate on non-deleted product                                                    |
| ------------ | ----------------------------------------------------------------------------------- |
| omitted      | All                                                                                 |
| menu         | menu exists and isEnabled is true (including manually unavailable and out-of-stock) |
| not_menu     | menu missing or disabled                                                            |
| low_stock    | inventory enabled, quantity positive, minimum non-null, quantity <= minimum         |
| out_of_stock | inventory enabled, quantity zero                                                    |

Do filtering in SQL, using scaled stock columns and exact null/boolean semantics. Order by normalized name then ID. Offset default 0, nonnegative safe integer; limit 10/25/50, default 25. Return matching total before slicing, even for empty pages beyond the end; echo validated offset and limit. Fetch page and total consistently using the established read-batch pattern, with the same predicate. No in-memory pagination, N+1, unbounded product download or public/menu routes.

Both GET operations return a complete explicit administrative projection with id, name, subtitle, description, categoryId/categoryName, imageKey/imageUrl, purchasePrice/salePrice, nullable menu/inventory configurations, derived stockStatus, sortOrder, version, createdAt and lastUpdatedAt. Do not expose normalizedName, deletedAt, raw scaled quantity, auth data or binary media. Join optional config rows without confusing absent configuration with disabled configuration. Use shared unscaleStock/stockStatus and strict response validation. The category name is derived from the active category, not copied onto Product; preserve the category ID/name pairing and treat inconsistent stored data as a safe failure rather than hiding corruption. Deleted rows are never returned. Review actual query plans and existing indexes with representative fixtures; add a migration only for a demonstrated need.

## 3. Product lifecycle and writes

Use server-generated UUID and timestamps; start version 1, createdAt = lastUpdatedAt. Each effective edit/soft deletion advances entity version once, and lastUpdatedAt must not go backward. Use the existing safe arithmetic/time guards, exact decimal scaling and normalizedName. Category assignment accepts null or an existing active category. Check references inside the atomic write as well as planning. Preserve category count semantics (all active assigned products). Never synthesize a category for Sin categoría.

### Creation

Apply defaults from createProductInput. Required trimmed name; nullable subtitle (150 UTF-16), description (1000), categoryId, prices, image and configs. Allow products with neither, either or both configurations. Product names need not be unique. A missing configuration is null. A complete configuration has all required fields, even when disabled. Menu availability defaults true on first configuration; minimumStock defaults null. Reuse domain mergeConfiguration and shared values where applicable instead of duplicating policy.

Prices are nullable nonnegative safe integers in installation currency minor units (PYG whole guaranies); zero is not null. Purchase price is reference acquisition cost per inventory unit when configured; sale price is per offered product. Enabled menu requires non-null sale price even when manually unavailable. Do not infer conversions, margins, recipes or accounting history.

### Partial update

Require expectedVersion and at least one writable field; supplied nested objects may not be empty. Read the active product with its configurations, merge only supplied fields and validate the final candidate. Omitted fields remain unchanged; explicit null clears nullable scalars. Existing menu/inventory config cannot be erased with null; absent config can remain null. Creating a config through PATCH requires sufficient fields; disabling retains stored values and re-enabling reuses them. Preserve manual availability independently of inventory.

Use the existing mergeConfiguration policy. For an existing inventory unit change require explicit stockQuantity and minimumStock (including null), and explicit purchasePrice if the previous price was non-null. Do not convert or reset quantities or cost automatically. Units unit/pair are whole integers; kg/g/l/ml support up to three decimals. Persist exact integer thousandths within maxScaledStock and never silently round. Reject invalid precision/quantity/unit combinations. Stock may be less than minimum. Disabled inventory preserves its numbers but is not_tracked. Enabled zero is out_of_stock; enabled positive at/below a non-null minimum is low_stock; otherwise in_stock. Low stock does not disable public visibility; no public endpoint in BE-04.

True no-op with matching version is a guarded 200 with the same version, timestamps, order and business fields, and replay record but no audit/business mutation. A stale version conflicts even for otherwise equal data. Compare effective persisted values (including display text and nested fields), not only search keys or raw JSON.

### Media boundary

BE-05 owns upload, R2, image association, stable URL creation and removal. Retain shared planned imageKey schema for compatibility with later work, but in BE-04 accept no non-null image association input. New products have null imageKey/imageUrl. Omitted imageKey on update preserves the existing pair; explicit null is a no-op when already null. Recommended conservative phase boundary: reject a change to an existing non-null image pair until BE-05, rather than silently dropping an asset association. Document this runtime limitation in OpenAPI and API-Contract.md; test it. Never accept client imageUrl, create fake asset rows, attach pre-seeded arbitrary keys or access R2. Read valid existing image pairs if present. Do not alter schema or shared future media contract unnecessarily.

### Deletion

Soft-delete only an active target at expectedVersion. Set deletedAt and lastUpdatedAt consistently; advance version once. Preserve historical product, category reference, image pair, configuration and related data. No hard deletion, cascading category deletion, R2 change or unrelated product update. Remove active menu membership by virtue of deletion and advance the singleton iff the deleted product was menu-enabled. Derived category count drops naturally. Return exactly empty 204; same-key replay still returns original 204. A fresh key for a deleted target yields NOT_FOUND under existing policy.

## 4. Ordering and concurrency

Follow Models.md and decision 004; category deletion already moves active products and advances affected product versions. Reuse order guards where justified; do not implement BE-06 reorder endpoint.

- Append new product and category moves to destination group; re-enabling membership appends to the active enabled menu tail. Null group is virtual and last in menu.
- Preserve positions on disabling membership, price/name/stock/manual availability-only edits and no-op; append disabled/unconfigured products on create or category move using the active destination group as the recommended implementation default. Enabled products append after enabled active members. Ties by ID, step 100, start at 100, guard overflow. Never impose unique order across products or rebalance unrelated rows.
- Increment menu_order.orderVersion once for effective add/remove of enabled membership or move of an enabled member between categories, including creation/deletion. A combined move+enable is one structural change, not two. Non-menu edits/moves and manual availability/stock/price changes alone do not change menu revision. Keep timestamp chronology for both entities and singleton.
- Guard the exact relevant tail, menu singleton (when changed), active references and product snapshot/configuration rows at dispatch. Non-menu tails can change without singleton revision; protect the actual tail rather than relying on revision alone. Guard derived category display name in the success projection, including concurrent rename. Concurrent category deletion, assignment, membership changes, stock edits or tail changes must not leave orphan active references, inconsistent positions, inaccurate response snapshots or partial configuration changes.
- Use bounded set predicates and safe expectedChanges/postconditions. Avoid global locks and unnecessary whole-catalog guards; justify proof of any join, ordering and cross-table dependency. Follow executor budgets and D1 limitations, including failure before dispatch for oversized/invalid plans. No automatic write retries or weakening of existing guarantees.

## 5. Durable idempotency and audit

Reuse the BE-02 public write port and D1 adapter, not direct mutation statements outside it. Stable versioned descriptors (recommended catalog.product.create.v1, catalog.product.update.v1, catalog.product.delete.v1) scope the actor, operation and key. Fingerprint canonical validated semantic input with method/path/query/body. Preserve omission versus explicit null for PATCH. Authentication and authorization precede replay and are rechecked in transaction; a matching live record precedes version/reference/resource evaluation. Conflicting digest returns IDEMPOTENCY_CONFLICT. Keep 24-hour retention, no automatic write retry, same key and semantic input on uncertain retry.

Plan one atomic batch containing guarded parent/configuration changes, any order revision, exact expected changes, audit and completion record. One audit for each effective product.created/updated/deleted action, none for replay/no-op; use safe minimal metadata and existing audit policy. Build strict success snapshot from the same trusted values used in SQL; prove parent fields, config presence/values, references/derived projection and order effects after business and audit triggers. Do not construct a recorded response by fetching after commit. A replay returns original historical response even if the product was later edited/deleted or category renamed. Reconcile authorized primary lookup after ambiguous or failed acknowledgement as existing executor requires. Never leak an old snapshot after permission loss.

See [BE-04 acceptance](Testing-BE-04.md) for evidence and [phase instructions](phases/BE-04-Products.md) for scope and gate.
