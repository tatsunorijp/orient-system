# Categories API — BE-03 implementation contract

## 1. Scope and existing contracts

All routes below use prefix `/api/v1/admin`. Use the existing `catalogId`, `createCategoryInput`, `updateCategoryInput`, `categoriesQuery`, `deleteQuery`, `categoryResponse` and `categoriesResponse` from `packages/contracts/catalog.ts`. These already enforce strict shapes, trimmed display text, nullable description, versions and pagination. Preserve the Product/Media/Menu contracts and existing Access API.

| Method and route         | Input                                       | Success                  | Allowed active roles | Idempotency-Key |
| ------------------------ | ------------------------------------------- | ------------------------ | -------------------- | --------------- |
| GET `/categories`        | Query `q?`, `offset?`, `limit?`             | 200 `CategoriesResponse` | owner, admin, user   | Not required    |
| GET `/categories/:id`    | UUID path                                   | 200 `CategoryResponse`   | owner, admin, user   | Not required    |
| POST `/categories`       | `CreateCategoryInput` JSON                  | 201 `CategoryResponse`   | owner, admin         | Required        |
| PATCH `/categories/:id`  | UUID path, `UpdateCategoryInput` JSON       | 200 `CategoryResponse`   | owner, admin         | Required        |
| DELETE `/categories/:id` | UUID path, `expectedVersion` query; no body | 204 empty                | owner, admin         | Required        |

No public category endpoint, bulk CRUD, independent category sort endpoint or product write endpoint. Categories have no image, availability, enabled flag, parent category, tenantId or independent menu membership.

Example create request:

```json
{ "name": "Bebidas", "description": "Bebidas frías" }
```

Response 201 (illustrative data):

```json
{
  "data": {
    "id": "715aa502-3805-4b2b-9acd-53ec251462d1",
    "name": "Bebidas",
    "description": "Bebidas frías",
    "sortOrder": 100,
    "version": 1,
    "createdAt": "2026-12-28T03:00:00.000Z",
    "lastUpdatedAt": "2026-12-28T03:00:00.000Z",
    "productCount": 0
  }
}
```

Example patch: `{"expectedVersion":1,"description":null}`. Omitted fields preserve existing values. On deletion send `DELETE /api/v1/admin/categories/{id}?expectedVersion=2` with the header and no body. List responses include `{ data: CategoryDTO[], pagination: { offset, limit, total } }`. All date fields are UTC ISO strings. No `deletedAt`, normalized search keys, internal data or `orderVersion` in CategoryDTO. The future admin menu owns the complete category ordering and menu revision envelope.

## 2. Request and security boundary

- Keep exact configured HTTPS Manager origin, credentials, current Access session verification, existing 8192-byte request limit, security headers and request IDs. Use a server-derived actor from the existing policy. Do not accept a client actor or tenant ID.
- Require owner/admin on all mutations before replay; the idempotency adapter checks current role/session again at database boundaries. Reads allow all active authenticated roles and are not keyed. Retain Access behavior and CORS for unrelated paths.
- Allow `Idempotency-Key` only in credentialed preflight for the opted-in category mutation paths/methods. Account for the existing Manager CORS middleware responding to OPTIONS before protected handlers. Avoid weakening origin validation, broad CORS changes or registering another route that bypasses protection. Test preflight and actual requests from allowed/denied origins, including an Access regression.
- Use `parseJson` or equivalent existing helpers; invalid JSON/content type use the existing 400/415 contract. Parse strict query fields without losing duplicates via `URLSearchParams`. `writeQuery` already rejects repeated fields; reuse or extract a narrowly scoped helper if needed. Reject unknown query fields and invalid path IDs. GET detail, POST and PATCH have no query fields. DELETE accepts exactly `expectedVersion`, no body (reject a nonempty body as invalid input rather than silently ignore it; preserve body limits).
- Reuse `writeContext`, `writeResponse`, `IdempotentWrite` and `createD1Write` through the public module. Proposed stable operation names: `catalog.category.create.v1`, `catalog.category.update.v1`, `catalog.category.delete.v1`. Use exact path/query/body semantic values after Zod parsing (represent absent body by null). The scope is staff/operation/key; new session of same authorized staff can replay. 24h from successful completion, no TTL extension. The accepted release-compatibility limitation in decision 005 applies.
- Keep `Cache-Control: no-store`, fresh `X-Request-Id`, exact saved JSON bytes for replay, no arbitrary persisted headers/cookies. Use strict `categoryResponse` for 201/200 and SQL NULL for 204. Do not require current resource existence or expectedVersion before replay. Input shape and current authorization must still be validated.

## 3. Reads: category counts, search and pagination

List active categories only (`deleted_at IS NULL`). Default list sort is `normalized_name ASC, id ASC`, independent of menu `sortOrder`. Query `offset` is a nonnegative safe integer, default 0; `limit` is exactly 10, 25 or 50, default 25. The current strict query schema parses canonical decimal strings. `q` is optional and, if supplied, must normalize to a nonempty string; use existing 1000 UTF-16 code-unit query bound. Reject empty, repeated, unknown or malformed query parameters. A large valid offset may return an empty page, with correct total. Do not impose a new arbitrary business limit on total categories.

`productCount` counts all active products assigned to the category, irrespective of menu configuration, availability, stock or inventory tracking. Exclude soft-deleted products and uncategorized products. Count zero for empty categories. Use the indexed `products_by_category` relationship, without N+1 queries, loading full product DTOs, or a denormalized stored count. Use a consistent database snapshot for page and total (e.g. two read statements in a single D1 batch or one equivalent statement). Reuse exactly the same filter; page-only window counts that lose total for empty pages are insufficient. Detail returns 404 for missing or deleted category and the same full DTO otherwise. Count, list and detail should be parameterized and use explicit projections. Test the actual chosen query plans; substring scans are expected and do not need a speculative index or cache.

### Name-only search — confirmed requirement

Search is a literal substring of the category's normalized **name only**, using the existing `normalizedName()` policy (NFD, remove marks, trim, lowercase, NFC). Interior whitespace is preserved. Unicode behavior is defined by that existing JavaScript helper; do not claim locale-aware case folding beyond it. A match in the description alone must not return a category. Keep description as a normal editable, nullable field and part of CategoryDTO.

Reuse the existing `categories.normalized_name` column. Normalize the validated `q` with `normalizedName()` and use a bound predicate such as `instr(normalized_name, ?) > 0` or equivalent correctly escaped LIKE. This treats `%`, `_` and quotes literally. Apply the same filter to the page and total, before pagination. Never rely on ASCII-only `NOCASE`, `LOWER` or `LIKE` as a substitute for the shared Unicode normalizer. Do not add a normalized description column, description index, backfill, migration, readiness check, search engine, custom extension, dependency or in-memory catalog scan for search. Existing schemas and populated installations already support name-only search. Preserve the existing 1000 UTF-16 code-unit `q` validation bound to avoid an unrelated contract change.

References: https://www.sqlite.org/lang_expr.html (LIKE limitations), https://developers.cloudflare.com/d1/worker-api/d1-database/ (batch and primary reads), https://developers.cloudflare.com/d1/best-practices/query-d1/ (conditional queries).

## 4. Create

- Parse `name` and optional nullable `description` using the existing schema. Store trimmed display name, normalized name and the nullable display description. Active normalized category names are unique, ignoring case/accents according to the existing normalizer. Soft-deleted names may be reused. Keep the partial unique index `active_category_name` and assert uniqueness inside the same write batch; do not rely solely on preflight or translate every unique violation to a category-name conflict.
- Generate server UUID once per candidate and choose a server timestamp. Set both timestamps to that same value and `version=1`, `deletedAt=null`. `productCount=0` in the resulting DTO.
- Append to the end of active category order: proposed first position 100, otherwise max active category sortOrder + 100, with deterministic ID tie-breaking. Guard tail and singleton revision at execution. Do not renumber all categories or reuse deleted names/positions as identity. Guard safe integer arithmetic and timestamp bounds.
- Insert one category, advance `menu_order.order_version` once (even for a category without products), update singleton timestamp, audit the effective creation, and complete the idempotency record in the same batch. Check resulting category, count, revision and values used in the stored response with postconditions. If two distinct creates race on the same normalized name only one may commit. Two same-name requests with different keys must not silently replay each other. An identical key replays its original 201 with the generated ID and bytes, without repositioning or increasing revision.

## 5. Edit

- Use `expectedVersion` and at least one mutable field (name/description). Missing/deleted target on a fresh operation is 404; stale expectedVersion is 409. Preserve omitted fields; normalize description blank to null per schema. A display-only spelling/case change is an effective change even if normalized key is unchanged. Keep name unique among active categories excluding the same ID.
- Effective name or description changes: update only changed data/derived keys, increment category version once and update lastUpdatedAt. Preserve ID, creation time, sortOrder and all product records. Category rename/description changes do not change `orderVersion`; categoryName is derived by future product reads and is not duplicated in products.
- A valid patch whose final values equal current persisted values is a true successful no-op: no category version/timestamp, no menu revision, no audit. Persist a 200 replay snapshot using guarded noop preconditions that cover expected version, effective equality, and all DTO dependencies including productCount. A stale version is not an allowed no-op.
- `productCount` can change independently of category version. For both change and noop, guard current count and all response dependencies at the transaction boundary. For a change, assert the expected final fields and count after business writes/audit and before completion. Never construct the replay body from an unguarded post-commit read. Keep the original response even if products are associated/disassociated later.

## 6. Delete — atomic unlinking and ordering

DELETE requires the category expectedVersion in the query. Do not hard-delete a category or any product, block deletion just because products exist, or create a synthetic default category row.

The following effects commit in one guarded D1 batch:

1. Verify the active category, expected category version, current menu structure revision, complete active product membership (identities and relevant versions/positions/configuration), and destination menu tail. Include all active associated products, not just menu members. A same-cardinality swap is not proof that the membership is unchanged. Deleted historical products remain linked and untouched. Protect against concurrent changes in dependencies used to calculate ordering and timestamps. Read-only preflight is advisory.
2. Clear categoryId for all non-deleted products currently assigned to the category. Increment each affected product version exactly once and set its lastUpdatedAt to a valid server timestamp. No other product fields or configurations change except ordering where necessary. Preserve purchase/sale price, image, availability and stock.
3. Append affected active menu-enabled products to the end of the existing active uncategorized menu group (regardless of manual availability or stock). Retain their prior relative order by `(sortOrder,id)`. Proposed allocation: destination menu tail + 100, + 200, etc. Use deterministic set-based SQL (window rank or equivalent, guarded against overflow). Non-menu active products also become uncategorized, but have no menu position to append; preserve their existing sortOrder as an engineering default. Future menu re-enable will append them per BE-04. Do not move existing uncategorized menu members. No new category ID for `Sin categoría`; it remains virtual and fixed last.
4. Soft-delete the category (set deletedAt and lastUpdatedAt to the same candidate timestamp, increment category version once). Advance menu singleton revision once and its lastUpdatedAt, even if the category was empty or no moved products are menu members. Preserve unrelated categories/products, historic deleted records and their references.
5. One logical category-deletion audit, postconditions proving the affected result, and one idempotency completion with 204/null. Verify no active product remains attached, all intended member changes occurred, ordering is as predicted, and the category and singleton match the expected result. No partial writes on conflict, audit failure, postcondition failure or failed completion. A replay returns the original 204 even though the category is now deleted.

### Limits and scalable membership proof

The BE-02 test-only adapter in `tests/idempotency-category.test.ts` proves deletion for 0, 3 and 128 members, set-based changes and rejection of equal-count swaps. It is not a production implementation. It serializes all membership tuples into one bound JSON string and changes sortOrder of all active members; adapt the ordering to the menu-only rule above.

Use the existing executor, not a series of independent batches or a per-product round trip. Keep every step's exact expected direct row count (including zero for an empty secondary set). Respect `maxStepChanges=10,000`, `maxBatchChanges=20,000`, 64 statements including generated ones, 100 bindings per statement, 1,024 per batch, 16,000 SQL bytes per statement, 128 KiB aggregate SQL, 64 KiB per bound string, 128 KiB string bytes per statement and 512 KiB aggregate string bytes. Validate preflight size before constructing an oversized plan. Do not assume the 10,000-row executor test implies 10,000 arbitrary JSON tuples fit a category delete.

Prefer compact, bounded membership proofs with parameterized `json_each` or equivalent set predicates. If one JSON string is insufficient, split the proof into bounded chunks that all execute within the same atomic batch, with total count plus exact identity/version/position/menu-membership checks to exclude extras. If using a revision instead, prove every relevant mutation maintains it; `orderVersion` alone does not guard all active non-menu products. Use existing indexes and document actual supported cardinality and technical limits. Never silently truncate the member set or loosen guards to pass a limit. Reject an unrepresentable plan without dispatch/effects, using safe existing service failure unless a specific new public error is justified. No arbitrary low commercial category-size cap. Test both a realistic large category and a membership representation beyond one 64 KiB bound string if the chosen strategy claims to support it. If a platform/contract boundary prevents that, report it explicitly with a safe failure test and rationale. Do not add a global product membership revision, rebalance machinery or new executor API unless necessary and clearly justified.

## 7. Errors, transactions and architecture

Use existing `{ error: { code, message, requestId } }`. Proposed new closed registry codes: `CATEGORY_NAME_CONFLICT` (409 normalized active name already exists), `VERSION_CONFLICT` (409 stale entity version) and `CATALOG_CONFLICT` (409 known related membership/order/count dependency changed; refresh/retry deliberately). Choose equivalent stable names only if needed to fit existing conventions and report the final contract. These names are engineering proposals, not a previously finalized user-facing copy. Keep all existing error codes/statuses unchanged. Reuse `VALIDATION_ERROR` (422) for invalid strict query/path/fields; no separate invalid-query code is required. Missing/deleted category on a fresh operation -> `NOT_FOUND` (404); if deletion occurs during a guarded plan, return the appropriate known concurrent conflict (a subsequent GET gives 404). Reuse 400 `IDEMPOTENCY_KEY_REQUIRED` / `INVALID_IDEMPOTENCY_KEY`, 409 `IDEMPOTENCY_CONFLICT`, 401/403 session/origin/role errors, 413, 415, 503 as applicable. Unknown SQL/constraint/postcondition errors and unverified outcomes fail safely as `SERVICE_UNAVAILABLE`. Do not expose raw provider messages, SQL, hashes, keys, tokens, payloads or stack traces.

All mutation planning must execute **inside the callback after the authorized idempotency lookup**; input-shape validation and authorization happen first, resource existence/version checks do not happen before replay. A returned `{kind:"rejected", error}` represents an expected business rejection; throwing arbitrary business errors from the planner may be sanitized as a service failure by the current executor. Map typed `PreconditionFailed.reason` only when the operation establishes the meaning. Use `VERSION_MISMATCH` for entity version predicates, `UNIQUE_CONFLICT` for guarded active-name checks and `MEMBERSHIP_CHANGED` for dependent set/count/order predicates (or equally clear mapping). Do not map every `AFFECTED_ROWS_MISMATCH` to a business conflict; unexpected counts and postconditions remain safe service failures. The executor performs authoritative recovery before reporting a failure. No new key is generated by the server after timeout.

Use existing idempotency port, `WriteStep`, `Assertion` and required postconditions; keep SQL in the infrastructure adapter. Plan read-only preflight; assertions inside the atomic batch. Use a trusted ID/timestamp candidate, guard safe integers/chronology (non-decreasing lastUpdatedAt, version differentiates changes within the same millisecond), and guard the actual inputs used to form the response. If clock moves backwards, do not persist an earlier timestamp; use a safe server-derived candidate at least as recent as the affected rows/singleton, or fail safely when limits cannot be satisfied. No-op must not change timestamps. Do not take expected row counts, assertion reasons or SQL from the client.

Proposed audit actions: `category.created`, `category.updated`, `category.deleted` (one per actual logical change; no audit for replay or true no-op). Keep IDs, actor, request ID, safe action and server time consistent with the existing audit schema; no new audit payload or table. No search-key backfill is needed for BE-03.

## 8. OpenAPI and durable handoff

Update the existing single OpenAPI document, using the real routes, existing security/cookie mechanism, request/response schemas, origin header, path UUID and query parameter definitions (wire strings before parsing), strict validation notes and relevant errors. Describe `Idempotency-Key` as required UUID header only for the three mutations. Explicitly document status 201 on create and 204 with no response content on delete. Keep fresh headers and no-store. Document only exposed routes; no speculative product/menu/media paths. Keep existing Access operation IDs, behavior and schemas compatible. Preserve existing API error envelope and login denial. Update permanent HTTP contract and persistence/adoption documentation after implementation, with the real chosen error names and search/ordering strategy, not merely the proposed examples in this file.
