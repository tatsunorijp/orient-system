# Catalog — boundary contracts

Use the existing strict Zod schemas and inferred types in `packages/contracts/catalog.ts`. BE-01 established the models and contracts; BE-02 established the shared idempotency infrastructure. Register and advertise each HTTP operation only in its implementation phase. Preserve existing Access behavior, error envelopes and compatible response schemas. Test JSON Schema conversion using the installed Zod version and describe refinements not expressible in JSON Schema. The [Categories](../../documents/API-Contract.md#categories) and [Products](../../documents/API-Contract.md#products) contracts are implemented. The permanent API contract and production tests describe their current behavior, including guarded image association in BE-05. The [Media API and FE-05 handoff](../../documents/API-Contract.md#media) and [decision 006](../../documents/006-media-recovery.md) describe the completed BE-05 implementation. The [implemented menu contract](../../documents/API-Contract.md#menu) and [persistence decision](../../documents/004-catalog-persistence.md) describe merged BE-06, including PR #22.

## Common primitives

UUIDs, nullable UUIDs, trimmed text with limits and null normalization, safe integer money, scaled-quantity validation, inventory unit, boolean configuration flags, positive integer versions and ISO UTC dates. Use strict objects at every level. Reject unknown fields and wrong types instead of coercing JSON strings to numbers or booleans. Query string parsers may explicitly parse canonical decimal integers. All write schemas exclude server-owned fields. No `tenantId` or client-set `categoryName`, `productCount`, `stockStatus`, `imageUrl`, `sortOrder`, `id`, `createdAt`, `lastUpdatedAt`, `deletedAt`, `version`.

Category and product names, descriptions, product subtitles and decoded `q` values must be well-formed Unicode. Reject unpaired UTF-16 surrogates at runtime before fingerprinting or planning a write. Valid pairs count as two UTF-16 code units. Keep this check out of generated schema patterns.

## Product inputs

Illustrative TypeScript shapes (actual types inferred from schemas):

```ts
interface CreateMenuInput {
  isEnabled: boolean;
  isAvailable?: boolean; // defaults true on first configuration
}
interface CreateInventoryInput {
  isEnabled: boolean;
  unit: InventoryUnit;
  stockQuantity: number;
  minimumStock?: number | null;
}
interface CreateProductInput {
  name: string;
  subtitle?: string | null;
  description?: string | null;
  categoryId?: string | null;
  imageKey?: string | null;
  purchasePrice?: number | null;
  salePrice?: number | null;
  menu?: CreateMenuInput | null;
  inventory?: CreateInventoryInput | null;
}
interface UpdateProductInput {
  expectedVersion: number;
  name?: string;
  subtitle?: string | null;
  description?: string | null;
  categoryId?: string | null;
  imageKey?: string | null;
  purchasePrice?: number | null;
  salePrice?: number | null;
  menu?: Partial<CreateMenuInput> | null;
  inventory?: Partial<CreateInventoryInput> | null;
}
```

Create omitted nullable fields/configs default to null, except nested defaults documented above. A complete inventory configuration requires explicit stock quantity and unit, even if disabled. Manager may choose quantity zero as an initial value. Create validation enforces enabled menu => sale price present. Update requires expectedVersion and at least one writable field; a supplied nested object cannot be empty. Omission preserves the stored value, including inside each nested configuration. Explicit null clears nullable scalar fields; `imageKey: null` clears both image fields. Null configuration may express an unchanged never-configured state in a full form submission, but cannot erase a persisted configuration. Partial changes to never-configured state must provide the fields needed to form a valid configuration. Disable-only update of a stored configuration is valid and retains other fields. Do not default omitted patch fields. Validate unit-specific quantity precision and the sale-price requirement against the merged object; do not reject a partial patch merely because a required field already exists in stored state. Domain pure merge/validation helpers may operate on configuration state or candidate product values without generating persistence metadata. DB references and concurrency checks belong to the application and infrastructure use cases. BE-05 implements association and clearing; see [create and edit product](../../documents/API-Contract.md#create-product).

## Category inputs

`CreateCategoryInput`: name required; description optional/nullable. `UpdateCategoryInput`: expectedVersion required; name and description optional (at least one present). Validate shape, normalize names, and leave active-name uniqueness to the database and guarded category use cases. Category and product deletion input: `expectedVersion` positive integer from query string; no body.

Category creation, enabled product creation and enabling previously absent or disabled membership are subject to [complete-menu capacity](../../documents/API-Contract.md#menu-capacity). A known capacity rejection uses `422 MENU_CAPACITY_EXCEEDED` in the existing error envelope. Invalid fields retain `422 VALIDATION_ERROR`. Keep the existing input schemas and replay snapshots.

## Query contracts

Administrative products: `q?` (name substring, trim/case/accent-insensitive), `categoryId?` (UUID or literal `uncategorized`), `status?` (`menu`, `not_menu`, `low_stock`, `out_of_stock`), `offset?` (nonnegative safe integer, default 0), `limit?` (10, 25, 50; default 25). Omitted status means all. All supplied filters combine with AND. Product list order normalized name then ID. Categories: `q?` (name substring only, trim/case/accent-insensitive; description is not searched), offset/limit same as products; normalized name then ID as the default administrative list order. Keep menu sorting separate. Limit query text using existing name/description bounds or a documented shared conservative cap; no coercion of invalid or duplicate query fields. The BE-03/04 implementations own SQL filtering and counts. Category selectors must receive all active category choices, either via complete admin menu (once available) or reading all pages, never only the first page.

## DTOs and envelopes

Use existing `{ data: ... }` envelope and `{ error: { code, message, requestId } }` for future HTTP routes. List responses add `pagination: { offset, limit, total }` beside data. Count reflects all matching records before slicing. Product DTO is the full Product from Models except `deletedAt` is absent, dates are ISO strings, and `categoryName: string | null` and `stockStatus: StockStatus` are derived. All normal administrative list/detail responses use this same complete DTO; no binary image contents. Category DTO excludes deletedAt, serializes dates, includes derived nonnegative integer `productCount`. `Category` in administrative menu should use the same category DTO; its total count is not the menu member count, which is derived from returned products. Administrative reads allowed for owner/admin/user, including currently agreed complete product DTO (purchasePrice private to authenticated Manager; finer cost permissions deferred). Public projections never include purchase price.

```ts
interface PaginatedResponse<T> {
  data: T[];
  pagination: { offset: number; limit: 10 | 25 | 50; total: number };
}
interface AdminMenuData {
  orderVersion: number;
  categories: CategoryDTO[];
  products: ProductDTO[];
}
interface PublicCategory {
  id: string;
  name: string;
  description: string | null;
}
interface PublicProduct {
  id: string;
  categoryId: string | null;
  name: string;
  subtitle: string | null;
  description: string | null;
  imageUrl: string | null;
  salePrice: number;
}
interface PublicMenuData {
  currency: string;
  categories: PublicCategory[];
  products: PublicProduct[];
}
```

Public sale price is non-null because membership requires it. Use the latest `salePrice` field name (supersedes the earlier public `price` proposal; report this in handoff for BE-06/storefront). Currency is an uppercase ISO 4217 code from installation configuration; BE-06 defines the installation binding and its validation; see [public menu](../../documents/API-Contract.md#public-menu). Admin menu returns all active categories and non-deleted menu-enabled products, ordered by category then product sortOrder and stable ID tie-break, null last; manual availability and stock do not exclude them. Public menu returns effectively visible products and only categories referenced by visible products; uncategorized products still returned with null categoryId. No internal keys, versions, purchase cost, inventory, timestamps, deletion flags or auth info in public DTO. Use explicit allowlisted projection, not spreading admin objects. BE-06 implements coherent D1 reads, DTO mapping and publication parity; see the [menu contract](../../documents/API-Contract.md#menu).

## Menu order and media schemas

```ts
interface ReorderMenuInput {
  expectedOrderVersion: number;
  categories: { categoryId: string | null; productIds: string[] }[];
}
interface ReorderMenuData {
  orderVersion: number;
}
interface MediaUploadData {
  key: string;
  url: string;
  contentType: "image/jpeg" | "image/png" | "image/webp";
  sizeBytes: number;
}
```

Arrays may be empty as required by an empty catalog or category. Reject duplicate category IDs (including null) and product IDs; null group only last and only with members. BE-06 implements exact current membership validation, atomic persistence and bounded input/plan handling; see [replace menu order](../../documents/API-Contract.md#replace-menu-order). No client-calculated sortOrder or category moves in reorder. Preserve the existing body cap for all unrelated routes. Media upload is multipart, not a JSON file body. BE-05 validates actual bytes, file signatures, size and digest, generates an immutable key and stable HTTPS public URL, and supplies authenticated previews. See the [permanent API contract](../../documents/API-Contract.md#media) for publication, request bounds and association rules and [decision 006](../../documents/006-media-recovery.md) for recovery and logical deletion.

## Endpoint map

All paths are relative to `/api/v1`. The [five category operations](../../documents/API-Contract.md#categories) and [five product operations](../../documents/API-Contract.md#products) are implemented. The four BE-05 media operations and product image changes are implemented and merged. The three BE-06 operations are implemented and merged.

| Phase | Method/path                  | Success                      | Access              |
| ----- | ---------------------------- | ---------------------------- | ------------------- |
| BE-03 | POST /admin/categories       | 201 CategoryDTO envelope     | owner/admin         |
| BE-03 | GET /admin/categories        | 200 paginated categories     | authenticated       |
| BE-03 | GET /admin/categories/:id    | 200 CategoryDTO envelope     | authenticated       |
| BE-03 | PATCH /admin/categories/:id  | 200 CategoryDTO envelope     | owner/admin         |
| BE-03 | DELETE /admin/categories/:id | 204 empty                    | owner/admin         |
| BE-04 | POST /admin/products         | 201 ProductDTO envelope      | owner/admin         |
| BE-04 | GET /admin/products          | 200 paginated products       | authenticated       |
| BE-04 | GET /admin/products/:id      | 200 ProductDTO envelope      | authenticated       |
| BE-04 | PATCH /admin/products/:id    | 200 ProductDTO envelope      | owner/admin         |
| BE-04 | DELETE /admin/products/:id   | 204 empty                    | owner/admin         |
| BE-05 | POST /admin/media            | 201 MediaUploadData envelope | owner/admin         |
| BE-05 | GET /admin/media/:key        | 200 image bytes              | authenticated       |
| BE-05 | DELETE /admin/media/:key     | 204 empty                    | owner/admin         |
| BE-05 | GET /public/media/:key       | 200 image bytes              | public if published |
| BE-06 | GET /admin/menu              | 200 AdminMenuData envelope   | authenticated       |
| BE-06 | PATCH /admin/menu/order      | 200 ReorderMenuData envelope | owner/admin         |
| BE-06 | GET /public/menu             | 200 PublicMenuData envelope  | public              |

All nine Catalog business mutation routes, including reorder, require `Idempotency-Key`, UUID generated once per logical operation and reused with the identical request on retry, including DELETE, multipart upload, and reorder. Retention default 24h; same actor/operation/key and different request fingerprint => conflict. Auth and authorization before replay, replay before checking resource version. Business writes + replay record + audit must be atomic in D1; R2 needs recoverable state/conditional operations. Use the implemented shared write port and policy in [decision 005](../../documents/005-idempotency.md). Do not ship a Catalog business mutation without it. Existing Access/session operations require separate safe treatment; never store credentials or tokens in generic replay records. Register stable applicable business conflict errors and OpenAPI operations only when implementing the corresponding endpoint. Preserve the existing error envelope and authentication behavior.
