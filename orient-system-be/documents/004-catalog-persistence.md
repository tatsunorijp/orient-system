# 004 — Catalog persistence and write boundaries

## Representation

Migration `0002_catalog` adds six tables. A product owns its two nullable prices in minor units, optional category and paired image key and URL. A missing configuration row means the feature has never been configured. Disable by changing its flag. Preserve other values, including manual availability when stock reaches zero. Foreign keys restrict hard deletion, including links from historical products and the asset creator's staff profile. Deactivating a staff member leaves the profile and assets intact.

Use the same server clock value for creation and last update. D1 stores integer milliseconds from the Unix epoch through year 9999. Use server-generated UUIDs and trimmed display text. Generate search keys with [normalizedName](../packages/catalog/values.ts) by decomposing to NFD, removing marks, trimming exposed whitespace, lowercasing and recomposing to NFC. Keep interior spaces. A partial unique index protects active category keys. Product keys may repeat. The name indexes support ordered reads. Parameterize later substring searches and escape LIKE wildcards. A leading wildcard generally requires a scan.

Reject product and category names and supplied search terms whose normalized key is empty. Omitted searches remain valid. Migration `0004_catalog_name_keys` guards inserts and key updates on both tables with triggers, preserving existing rows, indexes and foreign keys. D1 rejects empty and space-only keys. The application owns Unicode normalization. Check any manually populated catalog for invalid keys before upgrading, since triggers do not repair old data.

Store quantities as integer thousandths. Whole units and pairs must be multiples of 1000. Use [scaleStock and unscaleStock](../packages/catalog/values.ts) at the boundary, and do arithmetic only on scaled values. The inclusive maximum is 2^43 units or 8,796,093,022,208,000 thousandths. Above this point adjacent JavaScript numbers can be more than 0.001 apart. Validate the canonical decimal of the parsed number without rounding. JSON number parsing cannot recover digits already lost to floating-point conversion.

Migration `0003_menu_order_seed` initializes key 1 at revision 1 using the database clock, preserves an existing revision and prevents deletion. This revision tracks category and menu membership or order changes only. Ties in sort positions are valid and resolved by ID within each group. The virtual uncategorized group always comes last.

## Contract boundaries

Convert [Zod contracts](../packages/contracts/catalog.ts) with input mode for requests and output mode for responses. No catalog operation is registered yet. Future OpenAPI descriptions must explain rules that generated schemas alone cannot enforce.

- Trim before measuring UTF-16 code units. The current limits are 100 for names, 150 for subtitles and 1000 for descriptions. Blank optional text becomes null. Product and category searches use the name and description limits respectively. Preserve repeated query values for rejection before parsing. Numeric strings are allowed only for canonical query integers.
- Apply defaults only on creation. Require a nonempty patch and nonempty nested changes. Omission preserves saved values. Null clears nullable scalars and can only leave a configuration absent. Validate the merged configuration, including sale price, precision and unit changes. A new unit on an existing configuration needs explicit stock and minimum, plus explicit purchase price if one was set. Zero is a price.
- Check paired image fields, category ID and name pairing, menu membership and global reorder uniqueness, including the final position of any null group. Use the public allowlist and the field `salePrice` for the storefront. The installation supplies the ISO 4217 currency.

Administrative DTOs accept UTC ISO timestamps representable in D1 milliseconds. The last update must equal creation at version 1 and cannot precede it at later versions. Product DTOs and visibility policy share [stockStatus](../packages/catalog/values.ts). Missing or disabled tracking yields `not_tracked`. Zero takes precedence over the inclusive low-stock threshold. Positive stock above the threshold or without a minimum yields `in_stock`.

[CatalogError](../apps/api/src/modules/catalog/domain/product.ts) identifies expected merge failures by a stable, typed `code`. Distinguish removal from incomplete configuration, invalid prices from a missing required sale price, and invalid quantities from missing unit-change confirmations. Keep transport mapping outside the domain. Invalid scaled storage values still raise `RangeError`. Generated JSON Schema alone cannot enforce normalization, chronology, derived status or merged-state rules.

## Before accepting business writes

Use [the BE-02 write port](005-idempotency.md) for **every catalog mutation**, including deletes, multipart uploads and reorder. Authenticate and authorize before replay. Check a UUID idempotency key for the same actor, operation and request fingerprint before evaluating versions. Reject conflicting reuse. Commit the guarded mutation, audit and replay record atomically in D1. Default retention is 24 hours. Keep credentials and session secrets out of replay records. See the [Access applicability matrix](005-idempotency.md#access-applicability) for existing writes.

Row checks cannot enforce final state across tables. Immediate triggers for price and membership could reject valid intermediate states. Future use cases must guard against concurrent changes inside the same atomic write.

- BE-03 and BE-04 must check active references and the expected entity version, generate normalized keys and validate the merged state with [catalog policy](../apps/api/src/modules/catalog/domain/product.ts). An enabled menu requires a sale price even when unavailable. On category deletion, unlink active products and append affected menu members in deterministic order. Deleted products may keep their references.
- BE-05 must verify image bytes, signatures and ownership of the key and stable HTTPS URL. The limit is 2 MiB (2,097,152 bytes) for JPEG, PNG or WebP. Clear both image fields together and coordinate recoverable storage changes.
- BE-03 through BE-06 must advance each affected entity version and timestamp on effective changes only. Guard safe integer overflow. Advance the singleton once for category creation or deletion, menu membership or group changes, or reordering. Renaming, prices, stock and availability alone leave it unchanged. BE-06 must guard the expected order revision and complete membership, including empty categories, before saving order. No reorder may move a product across groups.
