# 004 — Catalog persistence and write boundaries

## Representation

Migration `0002_catalog` adds six tables. A product owns its two nullable prices in minor units, optional category and paired image key and URL. A missing configuration row means the feature has never been configured. Disable by changing its flag. Preserve other values, including manual availability when stock reaches zero. Foreign keys restrict hard deletion, including links from historical products and the asset creator's staff profile. Deactivating a staff member leaves the profile and assets intact.

Use the same server clock value for creation and last update. D1 stores integer milliseconds from the Unix epoch through year 9999. Use server-generated UUIDs and trimmed display text. Generate search keys with [normalizedName](../packages/catalog/values.ts) by decomposing to NFD, removing marks, trimming exposed whitespace, lowercasing and recomposing to NFC. Keep interior spaces. A partial unique index protects active category keys. Product keys may repeat. The name indexes support ordered reads.

Reject product and category names and supplied search terms whose normalized key is empty. Omitted searches remain valid. Migration `0004_catalog_name_keys` guards inserts and key updates on both tables with triggers, preserving existing rows, indexes and foreign keys. D1 rejects empty and space-only keys. The application owns Unicode normalization. Check any manually populated catalog for invalid keys before upgrading, since triggers do not repair old data.

Store quantities as integer thousandths. Whole units and pairs must be multiples of 1000. Use [scaleStock and unscaleStock](../packages/catalog/values.ts) at the boundary, and do arithmetic only on scaled values. The inclusive maximum is 2^43 units or 8,796,093,022,208,000 thousandths. Above this point adjacent JavaScript numbers can be more than 0.001 apart. Validate the canonical decimal of the parsed number without rounding. JSON number parsing cannot recover digits already lost to floating-point conversion.

Migration `0003_menu_order_seed` initializes key 1 at revision 1 using the database clock, preserves an existing revision and prevents deletion. This revision tracks category and menu membership or order changes only. Ties in sort positions are valid and resolved by ID within each group. The virtual uncategorized group always comes last.

## Category reads and query plans

The [read adapter](../apps/api/src/modules/catalog/infrastructure/reads.ts) selects only active categories. A correlated count includes all active assigned products, even when unavailable, out of stock, disabled or unconfigured. It excludes historical and uncategorized products. The count is derived in SQL and can change independently of the category version. Detail uses the same projection as the page.

The list and total share one Drizzle predicate and one D1 read batch. A supplied `q` uses `instr(normalized_name, ?) > 0` with the normalized string bound as data. This matches a literal substring of the name only. Descriptions never enter the predicate. The page orders by `normalized_name, id` and applies `LIMIT` and `OFFSET` in SQLite. The separate total survives an empty page. BE-03 reuses the existing keys and indexes without a migration or backfill.

[Local D1 query plans](../tests/categories-plans.test.ts) for the production statements show the following access paths.

| Statement                                   | Observed access                                                                                                                                                                |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Page and detail counts, write count guards  | Covering search on `products_by_category` with category ID and null deletion time. Detail finds the category by primary key.                                                   |
| Membership load and uncategorized menu tail | Search `products_by_category` in group order and join `product_menu` by product ID. The tail may visit disabled or unconfigured rows before finding an enabled member.         |
| Unlink and proof checks                     | The window reads the indexed active group. SQLite materializes the ranked rows and looks up update targets by ID. Each `json_each` tuple probes indexed product and menu rows. |
| Active-name checks and category tail        | Equality searches use the partial unique `active_category_name` index. The last active position comes from `active_category_order` in reverse order with `LIMIT 1`.            |
| List and total                              | The page scans `active_category_name` in display-list order. The local total scans `active_category_order`. The planner can choose another scan as data and statistics change. |

An ordinary B-tree cannot seek to an arbitrary `instr` substring. Both queries can examine the active set and large offsets require skipping matches. Exact counts still visit matching index entries. These plans justify retaining the indexes. Measure latency and rows read with representative installation data before changing them.

## Category changes

[Category policy](../apps/api/src/modules/catalog/domain/category.ts) starts a category at version 1 with equal timestamps and appends it at the largest active position plus 100, starting at 100. The [write adapter](../apps/api/src/modules/catalog/infrastructure/writes.ts) guards active name uniqueness, the exact tail and the singleton revision. Creation and deletion each increment that revision once.

Edits merge only supplied fields. Clearing a description and omitting it have different meanings. Display changes count even when the search key stays the same. An effective edit updates the timestamp and advances the category version once, preserving product rows and menu order. A matching version and unchanged values produce a guarded 200 replay record with no audit or other write to business data. A stale version conflicts even for equal values.

Deletion unlinks every active member in one set update. A running sum of enabled flags over the original `(sort_order, id)` sequence assigns only enabled members positions at intervals of 100 beyond the last enabled, active uncategorized product, or from 100 if none exists. Availability and inventory have no bearing on rank. Disabled and unconfigured members retain their positions. Each moved product advances one version, with its other fields and configurations preserved. Existing uncategorized products and deleted historical links stay intact.

A single candidate time is at least as recent as the category, affected rows and singleton for deletion. Deletion and last update use that same time. The category is soft-deleted and versioned even with zero members. The adapter rejects unsafe arithmetic and out-of-range time candidates. [Membership proofs](005-idempotency.md#category-membership-proofs), exact row counts, audit and idempotency complete in the same transaction.

## Product reads and query plans

The [product adapter](../apps/api/src/modules/catalog/infrastructure/product-reads.ts) uses a single projection for active page and detail reads. Category and both optional configuration joins have at most one match by primary key. SQL aliases keep the two names and enabled flags distinct in D1 batch results. A missing active category for a non-null assignment fails closed. The page and exact total share one predicate in one D1 batch. Only the page joins for display. The count joins a configuration only when its fields participate in the filter. SQL compares integer thousandths directly. The DTO uses the shared status policy after exact decoding.

[Local EXPLAIN tests](../tests/products-plans.test.ts) capture the generated SQL and parameters. With 256 products split between a category and the null group, the observed plans were as follows.

| Query                         | Access path                                                                                                                                                                                          |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page without a group          | Scan `active_product_name` in normalized name and ID order. Probe joined primary keys. Literal `instr` search has no substring seek.                                                                 |
| Counts without a group        | The default count scans the covering `products_by_category` index. Name search scans `active_product_name`. Menu and zero-stock counts can scan the relevant configuration and probe products by ID. |
| Category or null group        | Search `products_by_category` by assignment and null deletion time. The page uses a temporary B-tree for name order. The total needs no sort.                                                        |
| Detail and state proofs       | Detail searches all four primary keys. The full state predicate can instead use all four columns of `products_by_category` for the product. Configuration and reference checks remain indexed.       |
| Append and predecessor checks | Search the covering group index in reverse order without a temporary sort. Enabled-only selection probes menu by product ID and may skip several disabled rows.                                      |

Offset skips earlier matches. Exact totals and broad substring searches can still visit the whole relevant set. These measurements support retaining the existing schema through `0006` without a migration or backfill. Revisit group sorting and status selectivity using installation statistics and remote timings before adding indexes.

## Product changes

The [merge and ordering policy](../apps/api/src/modules/catalog/domain/product-change.ts) compares display text, assignments, prices and complete configurations. A matching no-op keeps identity, version, time and position. Otherwise the product advances once. Creation uses version 1 and equal timestamps. Effective changes take the latest of server time, prior product time and the singleton time when affected. Soft deletion uses the same value for deletion and last update and preserves both configuration rows, images and historical references.

On creation or a category move, append a menu-enabled product after the active enabled tail. For a disabled or unconfigured destination member, use all active products in that group. First enable and re-enable append to the enabled sequence. Start at 100, advance by 100 and break ties by ID. Disabling alone preserves position. The singleton advances once when enabled membership changes or an enabled member changes group, including combined moves and toggles. Manual availability, stock, prices and display edits leave it alone. [Guarded writes](005-idempotency.md#production-product-adapter) verify the product, configurations, destination and revision in one transaction.

## Menu admission

The complete menu fits when active categories plus active products with enabled menu membership total at most [`maxMenuEntities`](../packages/catalog/values.ts) (1,500). Empty categories count. Each uncategorized product counts like any other member, with no row for the virtual group. Stock and manual availability affect publication only. Deleted categories, deleted products and disabled or missing membership contribute zero.

Only category creation, enabled product creation and enabling an absent or disabled membership increase the total. The [product policy](../apps/api/src/modules/catalog/domain/product-change.ts) compares prior and merged membership separately from the append and revision decisions. A move of an enabled product changes the revision and destination tail without needing more room. Field edits, non-menu creation, disabling and deletion skip the capacity predicate too.

After an authorized replay miss, the [order adapter](../apps/api/src/modules/catalog/infrastructure/order.ts) checks for space alongside the singleton read. The [predicate](../apps/api/src/modules/catalog/infrastructure/menu-membership.ts) shares the two membership sources with the reorder proofs. A `UNION ALL` of constant rows with `LIMIT 1 OFFSET 1499` tests whether a 1,500th match exists. Its absence permits exactly one addition. A known full menu returns `422 MENU_CAPACITY_EXCEEDED` before business dispatch. The same test runs again inside the existing `MEMBERSHIP_CHANGED` assertion with the expected revision and time. The batch also checks the append tail. A lost guard rolls back and maps to `409 CATALOG_CONFLICT` after authorized winner lookup. Entity, revision, audit, postconditions and completion still use one guarded D1 batch.

[Local D1 measurements](testing.md#menu-admission) show an `active_category_order` scan, a `product_menu` scan and indexed product ID lookups with no temporary sort. The probe stops after 1,500 matches. It can examine additional disabled configurations and historical references before reaching that point. The two probes each add one numeric binding to an existing statement and add no round trips, statements or persistent state.

For an oversized installation, use the [ordinary lists and corrective mutations](API-Contract.md#menu-capacity). Deleting a category frees just its own place. Disabling or deleting an enabled product frees one place. Complete admin reads and reorder remain unavailable above the bound. The public projection can still fit independently.

## Menu snapshots and query plans

The [menu adapter](../apps/api/src/modules/catalog/infrastructure/menu-reads.ts) reuses category counts and the full joined product projection, including SQL aliases for overlapping D1 batch columns. Admin uses one three-statement D1 read batch for the singleton, active categories and enabled active products. Planning uses a second form of this batch with only position, identity, group, availability, version and time dependencies. A missing singleton or a member pointing at a missing or deleted category fails closed. No migration or extra index is needed.

Public uses one ordered result set. The selected columns are restricted to public product fields and category display data. The adapter builds groups in encounter order, fails on a broken assignment and verifies the installation-specific image URL against its key inside SQL. The [visibility predicate](../apps/api/src/modules/catalog/infrastructure/publication.ts) is shared with public media and tested against `publiclyVisible`. Public reads skip staff lookup. Neither menu read consults R2.

Both lists in each administrative batch use a 1,501-row sentinel limit. Public selects at most 1,501 joined rows. Check the combined count against 1,500 before returning a complete response. This bounds DTO construction and the memory for product and category text under the Catalog field limits. Admin and reorder share the same envelope. Public counts only returned groups and members and can still fit when admin is oversized. The limit does not cap total stored products or scans. Check counts before imports or bulk enablement. For persistent 503s inspect configuration, integrity and capacity, then plan a reviewed capacity change or an authorized membership correction through existing CRUD. Do not page, drop IDs or split a reorder.

[EXPLAIN QUERY PLAN on bound local D1 statements](../tests/menu-plans.test.ts) with 60 categories and 300 members showed the following.

| Operation                    | Observed path                                                                                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Singleton and categories     | Integer primary key for the revision, ordered `active_category_order` scan and covering `products_by_category` lookups for counts                       |
| Admin products and planning  | Scan `product_menu`, probe product primary keys and sort with a temporary B-tree. Admin also probes category and inventory indexes.                     |
| Public products              | Scan `active_product_name`, probe menu, inventory and category primary keys and use a temporary B-tree for cross-group order                            |
| Membership and update chunks | Scan `json_each`, probe category and product primary keys and the menu primary key. Category updates used `active_category_order` with position and ID. |

An ordered join spans two tables. No single additional sort index removes this work. Measure scanned rows and sort costs on the target installation before release. See [ordering proofs](005-idempotency.md#production-menu-adapter) and [capacity measurements](testing.md#menu-capacity).

## Image references

Migration `0007_media_intents` preserves all prior tables, keys, historical references, assertions and replay records. [Decision 006](006-media-recovery.md) describes the independent reservation, provider proof and retirement lifecycle. A usable asset has a matching ready generation and metadata with the same creator, size and type. An unverified legacy pair remains readable as product data and can be cleared, but cannot establish ownership of arbitrary bucket contents.

The product planner derives the pair from the installation API origin and validated key. Explicit association first checks readiness, then repeats it inside the guarded batch, including no-ops. The change verifies the pair and readiness after audit. Omission preserves the pair. Image changes advance the product once and never change order by themselves. Every product reference prevents media retirement, even a soft-deleted one. No product edit, deletion or scheduled sweep removes unused ready assets.

The [local plan tests](../tests/media-maintenance.test.ts) show a primary-key search on each of `media_assets` and `media_intents`, `products_by_image` for publication and reference protection, and product primary-key lookups for menu and inventory. The publication predicate can stop at the first eligible reference. An unpublished key can require inspection of all its references. Reservation uses `media_pending_scope`. The bounded backlog sample uses `media_due` without a temporary sort. Migration `0008_media_verification` adds the absence count and partial indexes `media_cleanup_due` and `media_verification_due`. The claim orders each class by due time and key and combines only bounded candidates. The result update uses indexed key lookups. Recheck remote cost and latency before release.

## Contract boundaries

Convert [Zod contracts](../packages/contracts/catalog.ts) with input mode for requests and output mode for responses. The [category](API-Contract.md#categories), [product](API-Contract.md#products), [menu](API-Contract.md#menu) and [media](API-Contract.md#media) operations share the Access OpenAPI document. The contract explains server-side refinements.

- Trim before measuring UTF-16 code units. The current limits are 100 for names, 150 for subtitles and 1000 for descriptions. Blank optional text becomes null. Product and category searches use the name and description limits respectively. Preserve repeated query values for rejection before parsing. Numeric strings are allowed only for canonical query integers.
- Apply defaults only on creation. Require a nonempty patch and nonempty nested changes. Omission preserves saved values. Null clears nullable scalars and can only leave a configuration absent. Validate the merged configuration, including sale price, precision and unit changes. A new unit on an existing configuration needs explicit stock and minimum, plus explicit purchase price if one was set. Zero is a price.
- Check paired image fields, category ID and name pairing, menu membership and global reorder uniqueness, including the final position of any null group. Use the public allowlist and the field `salePrice` for the storefront. The installation supplies the ISO 4217 currency.

Administrative DTOs accept UTC ISO timestamps representable in D1 milliseconds. The last update must equal creation at version 1 and cannot precede it at later versions. Product DTOs and visibility policy share [stockStatus](../packages/catalog/values.ts). Missing or disabled tracking yields `not_tracked`. Zero takes precedence over the inclusive low-stock threshold. Positive stock above the threshold or without a minimum yields `in_stock`.

[CatalogError](../apps/api/src/modules/catalog/domain/product.ts) identifies expected merge failures by a stable, typed `code`. Distinguish removal from incomplete configuration, invalid prices from a missing required sale price, and invalid quantities from missing unit-change confirmations. Keep transport mapping outside the domain. Invalid scaled storage values still raise `RangeError`. Generated JSON Schema alone cannot enforce normalization, chronology, derived status or merged-state rules.

## Shared write requirements

Use [the BE-02 write port](005-idempotency.md) for **every catalog mutation**, including deletes, multipart uploads and reorder. Authenticate and authorize before replay. Check a UUID idempotency key for the same actor, operation and request fingerprint before evaluating versions. Reject conflicting reuse. Commit the guarded mutation, audit and replay record atomically in D1. Default retention is 24 hours. Keep credentials and session secrets out of replay records. See the [Access applicability matrix](005-idempotency.md#access-applicability) for existing writes.

Row checks cannot enforce final state across tables. Immediate triggers for price and membership could reject valid intermediate states. Each write guards its dependencies in the atomic batch.

- Product mutations check active references and the expected entity version, generate normalized keys and validate the merged state with [catalog policy](../apps/api/src/modules/catalog/domain/product.ts). An enabled menu requires a sale price even when unavailable.
- Catalog mutations advance each affected entity version and timestamp on effective changes only. Guard safe integer overflow. Advance the singleton once for category creation or deletion, menu membership or group changes, or reordering. Renaming, prices, stock and availability alone leave it unchanged. Reorder guards the expected order revision and complete membership, including empty categories, before saving order. No reorder may move a product across groups.
