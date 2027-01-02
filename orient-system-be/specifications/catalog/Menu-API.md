# BE-06 — Administrative and public menu API

Active implementation context retained for independent review. Baseline develop `a7ab60d043bcea6b927c3333ec272426e94e33ee`. Read [ordering](Menu-Ordering.md), [acceptance](Testing-BE-06.md), [Models](Models.md), [Contracts](Contracts.md) and the permanent [API contract](../../documents/API-Contract.md). BE-04, BE-05 and FE-05 are merged. Reuse the existing Catalog module and actual Zod contracts. No storefront or Manager source changes in this phase.

## HTTP operations

All paths are relative to /api/v1.

- GET /admin/menu: 200 `{ data: AdminMenuData }`; active authenticated owner, admin or user. Full administrative menu, no pagination or filters.
- PATCH /admin/menu/order: 200 `{ data: { orderVersion } }`; owner/admin only; JSON body, one Idempotency-Key, no query. See [ordering](Menu-Ordering.md).
- GET /public/menu: 200 `{ data: PublicMenuData }`; unauthenticated, no query or body. The same public projection regardless of whether a caller supplies cookies or authorization headers.

Reject unknown/duplicate query fields, unexpected content, unsupported methods and noncanonical paths using the existing boundary and error envelope. Apply the FE-05 empty-stream correction when validating bodyless requests: EOF with zero bytes is valid, a non-null stream or Content-Length 0 alone is not proof of content/emptiness. Reuse narrowly scoped validation rather than add another unchecked body reader. Preserve request ID, security headers, sanitized errors and Cache-Control: no-store. Extend the exact Catalog mutation preflight for PATCH /admin/menu/order only, retaining current Manager Origin, CSRF, auth and role checks. Do not broaden preflight to arbitrary menu descendants. Recheck write authority inside the guarded transaction.

Public GET bypasses only application-level staff authentication, not infrastructure Access. Check verified API origin and installation configuration as for published media. A separate website origin will need credentialless reads: recommended engineering default is exact-route public CORS for GET /public/menu with wildcard allow-origin and no allow-credentials, without broadening admin/media policies or permitting writes. Verify the actual response and document the chosen policy. Do not change Cloudflare Access, DNS, R2 privacy, Workers preview or the live restaurant website; staging may still require Access for all actual requests. No remote deployment or anonymous-access claim based on a local test.

## Administrative menu

Use the existing closed `adminMenuResponse` and existing CategoryDTO/ProductDTO serializers:

```ts
interface AdminMenuData {
  orderVersion: number;
  categories: CategoryDTO[];
  products: ProductDTO[];
}
```

- Include every non-deleted category, even if empty or containing only non-menu products. Use the full category DTO; productCount remains the count of **all** non-deleted assigned products, not only menu members. The FE-06 section count is derived from returned members.
- Include every non-deleted product whose menu configuration has isEnabled true, even if manually unavailable or tracked stock is zero. Exclude disabled or absent menu configuration. Keep full product DTO, including purchasePrice, salePrice, inventory, categoryName, image pair, derived stockStatus, entity versions and timestamps; all current active staff roles can read these administrative fields.
- Sort categories by sortOrder then ID. Sort products in category order, then each group's product sortOrder then ID. Uncategorized products have categoryId and categoryName null, grouped after all real categories. No fake category row or synthetic ID. Keep existing name-based category/product lists unchanged.
- Return the singleton menu orderVersion from the same coherent database snapshot as membership, order and DTO fields. Empty catalog returns both empty arrays and the current positive revision, not 404. Missing singleton or contradictory persisted references are integrity failures; do not invent a revision, silently drop a row or mislabel it as uncategorized.

Use a consistent D1 read boundary (prefer one local D1 batch for revision, categories/counts and ordered joined products, or one bounded SQL snapshot if more suitable). Separate independent reads can otherwise return mismatched orderVersion and membership. Reuse the existing category and product projection/decoding logic, with explicit SQL aliases where Drizzle reconstructs joined batch rows. No N+1 queries, no per-category GET, no per-product R2 HEAD. Use indexed predicates and deterministic order; measure real query plans. Return the complete menu; do not silently truncate or paginate. Bound response work and memory with an explicitly justified technical envelope consistent with reorder feasibility and Worker constraints. A limit or integrity failure must fail closed with a documented sanitized 503, not an incomplete 200. Measure representative catalogs, empty data and the chosen boundary.

## Complete-menu capacity

The administrative snapshot and full reorder support **1,500 entities combined**. Count every active category, including empty ones, plus each active product with `menu.isEnabled` true. Stock, manual availability and assignment do not affect this count. An uncategorized member counts once. The virtual group contributes zero. Deleted rows and products with absent or disabled menu configuration contribute zero. Products outside the menu can still be stored.

Category creation, enabled product creation and the first enable or re-enable of an existing product each add one. After an authorized replay miss, reject a valid addition to a known full or oversized menu with **422 MENU_CAPACITY_EXCEEDED** and the message `The menu has reached its maximum capacity.` Use the [standard error envelope](../../documents/API-Contract.md#menu-capacity). Invalid fields retain **422 VALIDATION_ERROR** and stale product versions retain **409 VERSION_CONFLICT**. A planned addition that loses the [transactional admission check](Menu-Ordering.md#membership-admission) returns **409 CATALOG_CONFLICT** after winner reconciliation. Preserve existing version and authorization checks.

Keep non-menu creation, field edits, enabled transfers, disabling and deletion available even on an oversized import. Use ordinary category and product lists and mutations to reduce membership until a complete menu fits again. Reads and reorder planning still fail closed with **503 SERVICE_UNAVAILABLE** on excess, broken integrity or execution failure. The public read applies its own bound to visible products and their real categories only.

## Public menu

Use the existing independent `publicMenuResponse` allowlist:

```ts
interface PublicMenuData {
  currency: string;
  categories: { id: string; name: string; description: string | null }[];
  products: {
    id: string;
    categoryId: string | null;
    name: string;
    subtitle: string | null;
    description: string | null;
    imageUrl: string | null;
    salePrice: number;
  }[];
}
```

Only effectively visible products participate:

- Non-deleted product, enabled menu, manual availability true.
- Non-null sale price (zero is valid).
- Inventory absent or tracking disabled, or tracked stock strictly greater than zero. Low stock is visible, zero tracked stock hides it. Replenishment restores it only while manual availability is true.
- Active real category or null. Do not convert a contradictory deleted/missing category reference into an uncategorized product.
- Categories contain only active categories referenced by at least one visible product, in the same relative order as admin. Empty or all-invisible groups disappear. Visible uncategorized products remain last, without a synthetic category. Empty public menu still returns currency and empty arrays.

Use the same predicate as the existing domain `publiclyVisible` and BE-05 published media query. Prefer a small shared infrastructure SQL predicate or explicit parity tests rather than duplicate diverging policies. Fetch and project only approved public fields, never spread an admin DTO then remove known sensitive fields. No purchasePrice, imageKey, inventory, stockStatus, staff/session info, internal timestamps, versions, counts, sortOrder, deleted flags or orderVersion. No binary bytes or signed/credentialed URL. Stable imageUrl is the existing server-managed public route for an associated image; null remains null. No R2 lookups per member. Public image authorization remains independent and checks current ready metadata and eligible references on every image GET. Do not claim a menu snapshot can guarantee subsequent image availability during concurrent edits or provider outages.

Read categories and products coherently; filter categories from the same visible product set or one snapshot, avoiding stale group membership. No-store initially; no CDN cache, ETag, versioned cache or purge service in this phase. Storefront optimization/lazy image loading remains future client work. Use exact same ordering as admin filtered to visible members. Do not implement hours, ordering, cart, restaurant settings or storefront HTML.

## Installation currency

Existing public schema accepts a three-uppercase-letter currency and product prices are integer minor units. Select an installation-owned nonsecret binding, proposed `CURRENCY`, with explicit PYG for demo/local and the current Paraguayan example. No inferred locale, country, currency conversion or silent fallback in production. Validate before public use; missing/malformed or unsupported configured currency must fail as configuration error, without exposing settings. Use a small pinned validation strategy compatible with Worker runtime and existing schema; if validating actual ISO 4217 membership, document the source and do not rely on arbitrary three-letter strings or an unpinned runtime list as authoritative. Keep the semantic contract uppercase ISO 4217. Test a second valid currency in an isolated installation (e.g. USD), preserving integer values without conversion. No restaurant settings UI, currency editing endpoint, DB migration for settings or currency lock workflow. The current Manager remains PYG-formatted; multi-currency UI changes are not in this phase.

If a binding is introduced, update Bindings, local Wrangler, test fixtures, credential-free example, strict staging manifest/inventory/render validation and operator guidance together. Preserve existing target/resource identity checks and do not silently accept missing or unexpected configuration. Private existing release inventories will require operator review before a later real deployment. No actual remote changes.

## Handoff

FE-06 can estimate occupancy from both full admin array lengths. Filters and category product counts cannot establish available space. Follow the [approved FE-06 modal behavior and proposed messages](../../documents/API-Contract.md#fe-06-handoff) for `MENU_CAPACITY_EXCEEDED`. Preserve the editor, draft and confirmed image key. Never retry automatically. If an earlier attempt may have committed, continue same-key recovery before treating the action as rejected.

Report exact request/response schemas and status/code pairs, configuration requirements, publication/CORS policy, measured supported menu size and snapshot limitations for FE-06. The Manager will use the admin menu for the default Menu tab and the existing product editors/actions; FE-06 handles layout, filters, local reorder draft and cache integration. Do not implement those in BE-06.
