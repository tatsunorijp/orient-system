# Catalog — implementation context

## Purpose and scope

Catalog supports independent restaurant installations: one product can be a menu item, an inventory item, both, or neither. It supplies the Manager and, later, the public storefront. This specification is the current catalog-specific source of truth. It supersedes conflicting catalog sections of `specifications/all/Models.md` and `API.md`; non-catalog decisions remain untouched. It does not authorize work outside the selected phase.

## Read by task

| File                                          | Use                                                     |
| --------------------------------------------- | ------------------------------------------------------- |
| [BE-05 — Media and R2](phases/BE-05-Media.md) | Active phase, implementation order and gate             |
| [Media API](Media-API.md)                     | Upload/read/delete, publication and product association |
| [Media recovery](Media-Recovery.md)           | Durable D1/R2 recovery and failure boundaries           |
| [BE-05 tests](Testing-BE-05.md)               | Media acceptance matrix                                 |
| [Models](Models.md)                           | Shared domain objects, persistence and invariants       |
| [Contracts](Contracts.md)                     | Shared boundary contracts and planned endpoint map      |
| [Testing](Testing.md)                         | Catalog regression index                                |

Read the root and backend AGENTS.md first. Consult the backend README and permanent documents only as relevant. Use [decision 004](../../documents/004-catalog-persistence.md) for persistence, [decision 005](../../documents/005-idempotency.md) for durable idempotency, the [API contract](../../documents/API-Contract.md) for exposed operations and the [testing guide](../../documents/testing.md) for verification. Do not expand AGENTS.md into a second feature specification or inspect unrelated Manager references.

## Roadmap

BE-01 and BE-02 are complete. The five [BE-03 operations](../../documents/API-Contract.md#categories) are complete and integrated with the Manager. The five [BE-04 operations](../../documents/API-Contract.md#products) are complete. The FE-04.1 interaction refinements are merged. BE-05 media operations and product image association are implemented and remain under independent review.

| Phase | Status   | Scope                                                                                     |
| ----- | -------- | ----------------------------------------------------------------------------------------- |
| BE-01 | Complete | Domain models, database schema/migrations, contracts and validation                       |
| BE-02 | Complete | Durable idempotency, guarded atomic writes, replay and 24-hour default retention          |
| BE-03 | Complete | Categories API, counts, normalized name-only search, nullable unlinking and soft deletion |
| BE-04 | Complete | Products API, full administrative DTOs, filters, offset pagination, versioning            |
| BE-05 | Active   | Media operations, R2 bindings and recovery, product image association                     |
| BE-06 | Planned  | Administrative/public menu, atomic ordering and backend quality review                    |

Frontend phases proceed separately. Orders, inventory movements, purchasing, financial history, recipe costing, offline storage and dedicated caching are out of scope. Future orders must validate current prices and stock and perform atomic, idempotent decrements.

## Latest confirmed decisions

- Product owns nullable `purchasePrice`, `salePrice`, `imageKey`, `imageUrl`; neither configuration owns price or image. Sale price is required when menu membership is enabled; zero differs from null.
- Category search matches normalized name only, ignoring case and accents; description remains editable and returned, but is not searchable. Product and category soft deletion; active category names unique ignoring case and accents; product names may repeat. No synthetic default category; nullable categoryId; `Sin categoría` is a UI grouping, always last.
- Created and last-updated timestamps coincide at creation. Entity versions start at 1. Separate menu structure revision avoids stock/price changes invalidating order drafts.
- Independent nullable configurations; disabling preserves data. Inventory uses unit, pair, kg, g, l, ml; weights/volumes allow up to three decimals. Low stock is warning only.
- Full administrative menu includes unavailable items and empty categories; public menu excludes invisible items and empty categories. General products/categories lists use offset pagination; full product DTOs for administrative editing.
- All Catalog database mutation requests must use durable idempotency. Authenticate and authorize before replay; use the same key and semantic input for an uncertain retry within retention. Never persist credentials or session secrets. Decision 005 records the Access assessment and accepted cross-release compatibility limitation.
- Images support static JPEG, PNG and WebP up to 2 MiB, 4096 pixels per side and 12,000,000 total pixels. Store exact bytes in private R2, metadata in D1 and a stable server-managed URL on the product. Logical deletion precedes scheduled physical cleanup.

## Context precedence

Use explicit project decisions and this feature specification before older general proposals. Do not reintroduce `unitsPerServing`, top-level `isAvailable`, `isActive`, menu-owned price, cursor pagination, a mandatory category or category deletion blocked solely because products reference it. Where a detail is an engineering default rather than a confirmed product decision, it is labeled as such. Report material conflicts rather than silently selecting behavior.

Retire completed phase-specific specifications only after their lasting decisions and test requirements are preserved in permanent documentation and tests. Keep current models, contracts and the regression index while Catalog development continues.

The temporary BE-03 and BE-04 implementation and acceptance files were retired after merge. Their historical versions remain at the [completed Catalog baseline](https://github.com/tatsunorijp/orient-system/tree/a6eba8f61dae5ea3bb9a56dffa5a82dbc722441e/orient-system-be/specifications/catalog). Use the permanent API, persistence, idempotency and testing guides and the production regression suites for implemented behavior. Preserve this shared context for the remaining Catalog phases.
