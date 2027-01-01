# Catalog — models and invariants

## Conventions

Single-tenant per installation; no tenant ID. Server-generated UUIDs for products and categories, server-generated opaque media keys. API camelCase, SQL snake_case; existing D1 schema uses INTEGER epoch milliseconds (`timestamp_ms`), and DTOs use UTC ISO 8601 strings. Use `createdAt`, `lastUpdatedAt`, `deletedAt` for catalog entities without changing existing auth `updatedAt` fields. `version` starts at 1; only actual persisted changes increment it. Timestamp on creation is exactly the same for createdAt and lastUpdatedAt. Never use a client-provided timestamp or server-owned ID/version as a writable value. Guard integer overflow. All entity edits, including stock, category assignment and order position changes, increment the affected product/category version and update lastUpdatedAt; replay and true no-op do not.

## Logical models

```ts
type InventoryUnit = "unit" | "pair" | "kg" | "g" | "l" | "ml";
type StockStatus = "not_tracked" | "in_stock" | "low_stock" | "out_of_stock";
interface Product {
  id: string;
  name: string;
  subtitle: string | null;
  description: string | null;
  categoryId: string | null;
  imageKey: string | null;
  imageUrl: string | null;
  purchasePrice: number | null;
  salePrice: number | null;
  menu: MenuConfiguration | null;
  inventory: InventoryConfiguration | null;
  sortOrder: number;
  version: number;
  createdAt: Date;
  lastUpdatedAt: Date;
  deletedAt: Date | null;
}
interface MenuConfiguration {
  isEnabled: boolean;
  isAvailable: boolean;
}
interface InventoryConfiguration {
  isEnabled: boolean;
  unit: InventoryUnit;
  stockQuantity: number;
  minimumStock: number | null;
}
interface Category {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  version: number;
  createdAt: Date;
  lastUpdatedAt: Date;
  deletedAt: Date | null;
}
interface MediaAsset {
  key: string;
  contentType: "image/jpeg" | "image/png" | "image/webp";
  sizeBytes: number;
  createdByUserId: string;
  createdAt: Date;
}
interface MenuOrder {
  orderVersion: number;
  lastUpdatedAt: Date;
}
```

Domain quantities are decimal values at the boundary; arithmetic uses scaled integers internally. Use explicit names for persisted scaled values. Derived DTO fields are not part of stored Product/Category: `categoryName`, `stockStatus`, `productCount`. There is no product type, variant, `isActive`, `unitsPerServing`, or separate financial entity.

## Field rules

| Field                             | Rule                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Product.name                      | Trim, nonblank, duplicates allowed; identifier is UUID                                                  |
| Category.name                     | Trim, nonblank, unique normalized name among non-deleted categories                                     |
| subtitle/description              | Nullable; trim outer whitespace, blank becomes null; plain text                                         |
| categoryId                        | Nullable; reference an existing non-deleted category when assigning                                     |
| purchasePrice                     | Nullable, nonnegative safe integer in currency minor units; reference acquisition cost per product unit |
| salePrice                         | Nullable, nonnegative safe integer in currency minor units; required if menu enabled, zero valid        |
| imageKey/imageUrl                 | Both null or both non-null; key references media metadata, stable HTTPS URL is server-generated         |
| sortOrder                         | Nonnegative safe integer, server-owned; tie-break by ID                                                 |
| version/orderVersion              | Positive safe integer, server-owned                                                                     |
| createdAt/lastUpdatedAt/deletedAt | UTC, lastUpdatedAt >= createdAt; deletion timestamp when present >= createdAt and <= lastUpdatedAt      |

Engineering defaults for this phase: name <= 100, subtitle <= 150, description <= 1000 UTF-16 code units after trim, reject control characters in single-line fields, permit normal multiline description. These limits originate from the earlier draft/prototype and are not independently user-approved maxima. Use shared named constants; report conflicts. Currency is an installation concern (PYG uses whole guaranies); no hard-coded currency in the Product row or new restaurant settings schema.

Prices are reference values, not accounting history. For a tracked product, acquisition price is per configured inventory unit; otherwise per product unit. Sale price is per product as offered/sold. Do not infer a selling-unit conversion, package conversion, margin or recipe cost. A unit change requires explicit quantities and minimum (including null); if an existing purchase price would be reinterpreted, require explicit confirmation/re-entry of purchasePrice in the future write flow. Do not invent conversion rules. Historical acquisition costs and sale snapshots belong to future modules.

## Menu and inventory lifecycle

- A never-configured feature is null. Both may be null or disabled; product still exists. No implicit membership based on having a price/image/stock.
- Menu isEnabled and isAvailable independent. First configured menu defaults manual availability to true; a missing configuration is not enabled. An enabled menu must have salePrice !== null even if manually unavailable. A disabled/null menu can have any valid nullable sale price.
- Inventory must contain a valid unit, nonnegative stock and optional nonnegative minimum whenever a configuration exists. First configuration requires unit and quantity (UI may initialize quantity to 0); omitted minimum defaults null. Unit/pair require integer quantities/minimum. kg/g/l/ml permit up to three decimal places. No minimum <= current stock restriction.
- Disabling a configuration preserves all its data. Re-enabling reuses existing values after validation. Never clear saved configurations by passing null in a patch; reject attempts to null existing configs. Price/image remain independent and preserved on feature toggles. Never auto-adjust manual availability due to inventory.
- Stock status: null/disabled -> not_tracked; enabled and zero -> out_of_stock; enabled positive and minimum non-null with quantity <= minimum -> low_stock; otherwise in_stock.
- Public visibility: product not deleted AND menu enabled AND manual availability true AND (inventory null/disabled OR stock > 0). Valid enabled menu has a sale price. A low-stock product is still visible. Replenishment restores visibility only if manual availability remains true.

Use integer scale 1000 for every persisted quantity, including unit/pair (multiples of 1000). Decimal inputs must be finite, nonnegative, exactly representable at the allowed precision, and map to a safe integer. Reject rather than silently rounding extra decimal places; use robust decimal-to-integer conversion and test cases such as 1.001, 0.1, and overflow. Never store REAL stock quantities or perform floating-point stock arithmetic. Conversion back to API numbers must round-trip safely; if extreme values cannot round-trip, reject them (document bounds). Engineering preference: one shared conservative safe bound if necessary, no arbitrary low business cap without justification.

## Categories and ordering

Normalized category name key: trim, Unicode NFD, remove combining marks, lowercase, NFC. Preserve original trimmed display name. Use the same explicit algorithm for product name search key (nonunique); avoid relying on SQLite NOCASE for accented names. Document that leading/trailing spaces are ignored, interior spaces are not collapsed by default. Category search uses only the existing normalized name key. Bind the literal substring with `instr`. Descriptions are excluded. No description key, migration or backfill is needed.

Category deletion in BE-03 atomically sets categoryId=null for all non-deleted referencing products (versions/timestamps updated), appends affected menu products to the uncategorized group in deterministic relative order, soft-deletes category, and changes menu orderVersion. Historical deleted products may retain their references. The name is derived at read time by join, never duplicated on Product; null category gives null categoryName and UI renders `Sin categoría`. `productCount` counts all non-deleted products assigned to a category, not only menu products. The Manager menu section count instead counts its menu members, even unavailable/out-of-stock.

Ordering: category sortOrder globally; product sortOrder within category; null category always last. New category/product appended to end of its group. Moving category appends to destination. Re-enabling menu membership appends to end of the menu group; manual availability or stock changes do not reposition. Disabled menu members retain data and will be appended on re-enable. BE-03 appends categories and moved enabled members in steps of 100 with ID as the tie-breaker. Disabled and unconfigured members retain their positions on category deletion. See [category changes](../../documents/004-catalog-persistence.md#category-changes). Do not impose unique sortOrder across all products or enforce impossible uniqueness with nullable grouping. Reordering cannot move products between categories. BE-06 will validate complete category and menu member sets including empty categories, and save in one atomic operation. `Sin categoría` is virtual, not a row; include null group in reorder payload when there are uncategorized menu members; it is fixed last.

MenuOrder is a singleton with fixed internal key 1, initial orderVersion 1, lastUpdatedAt from migration clock. Increment once per effective mutation affecting menu structure/order: create/delete category (even empty), add/remove menu member, move menu product between categories, or reorder category/member. Non-menu product edits that do not change menu membership/order and price/name/availability/stock updates do not change orderVersion. Category rename does not change structure revision. This is not a global catalog version. Future write transactions must maintain both entity and menu versions as applicable.

## Persistence design

Use the existing Drizzle SQLite schema entry point. Keep all old auth tables/constraints/triggers unchanged.

| Table             | Key and important columns                                                                                                                                                                                |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| categories        | UUID id, name, normalized_name, description, sort_order, version, created_at, last_updated_at, deleted_at                                                                                                |
| media_intents     | immutable object key, generation, actor and request scope, digest and type, state, reservation and due times, absence checks                                                                             |
| media_assets      | opaque key, content_type, size_bytes, created_by_user_id, created_at                                                                                                                                     |
| products          | UUID id, category_id nullable FK, name, normalized_name, subtitle, description, image_key nullable FK, image_url nullable, purchase_price nullable, sale_price nullable, sort_order, version, timestamps |
| product_menu      | product_id PK/FK, is_enabled, is_available                                                                                                                                                               |
| product_inventory | product_id PK/FK, is_enabled, unit, stock_quantity_scaled, minimum_stock_scaled nullable                                                                                                                 |
| menu_order        | fixed integer PK 1, order_version, last_updated_at                                                                                                                                                       |

Use foreign keys with restrictive deletion semantics (no accidental cascades of historical products or assets). Media creator is staff profile ID (not auth subject); avoid cascading asset deletion on user removal. Follow existing staff lifecycle and document FK policy. Media metadata is only for catalog assets; do not create fake image URLs or R2 objects. Uploads support static JPEG, PNG and WebP up to 2,097,152 bytes, 4096 pixels per side and 12,000,000 pixels. Asset keys are opaque safe path segments. The application verifies readiness and derives matching URLs. The database enforces pair nullability. See [decision 006](../../documents/006-media-recovery.md) for permanent generations and scheduled verification.

Use a partial unique index on category normalized_name WHERE deleted_at IS NULL (deleted names can be reused). Index active category/order and product category/order/name access, image references and relevant foreign keys. Configuration PK indexes cover one-to-one joins. Add only justified indexes; no speculative full text engine. Use checks for boolean values (0/1), enum values, exact integer storage/ranges (SQLite dynamic typing), nonnegative quantities/monetary values, unit/pair divisibility, valid versions/timestamps, fixed singleton key and media size/MIME. DB cannot express all domain invariants with row CHECKs: normalized keys are application-generated; active-reference validation, enabled-menu/price checks across tables and related updates must be enforced by future atomic guarded write paths (or narrowly scoped constraints/triggers if proven compatible). Do not invent write order that makes valid atomic transitions impossible. Document remaining cross-table invariants and owners. The shared idempotency tables and transactional write design were implemented in BE-02; use [decision 005](../../documents/005-idempotency.md) for every Catalog mutation. Preserve the established schema, migrations and invariants. Introduce additive persistence changes only when required by the active phase and prove populated-data compatibility.
