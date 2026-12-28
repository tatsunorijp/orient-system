# Catalog — implementation context

## Purpose and scope

Catalog supports independent restaurant installations: one product can be a menu item, an inventory item, both, or neither. It supplies the Manager and, later, the public storefront. This specification is the current catalog-specific source of truth. It supersedes conflicting catalog sections of `specifications/all/Models.md` and `API.md`; non-catalog decisions remain untouched. It does not authorize work outside the selected phase.

## Read by task

| File                                               | Use                                                             |
| -------------------------------------------------- | --------------------------------------------------------------- |
| [BE-02 — Idempotency](phases/BE-02-Idempotency.md) | Current phase and acceptance gates                              |
| [Models](Models.md)                                | Domain objects, persistence, invariants, future write semantics |
| [Contracts](Contracts.md)                          | Zod input/output schemas and future endpoint boundaries         |
| [Testing](Testing.md)                              | Catalog regression index and BE-02 acceptance tests             |

Read the root and backend AGENTS.md first. Consult the existing backend README, `documents/testing.md`, `documents/API-Contract.md`, database schema, migrations, contracts and tests when relevant. Do not expand AGENTS.md into a second feature specification.

See [decision 005](../../documents/005-idempotency.md) for implemented guarantees and adoption requirements, [Idempotency](Idempotency.md) for the requirements and [Development workflow](Development-Workflow.md) for local verification.

## Roadmap

BE-01 and BE-02 provide the foundation. BE-03 is the next separate phase. No business endpoints are exposed.

| Phase | Scope                                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------ |
| BE-01 | Domain models, database schema/migrations, contract schemas and validation; no business endpoints      |
| BE-02 | Shared durable idempotency infrastructure, atomic guarded writes and replay; 24-hour default retention |
| BE-03 | Categories API, including counts, nullable unlinking and soft deletion                                 |
| BE-04 | Products API, full administrative DTOs, filters, offset pagination, versioning                         |
| BE-05 | Media upload/retrieval/deletion, R2 bindings and recovery, product image association                   |
| BE-06 | Full administrative/public menus, atomic menu ordering and final backend review                        |

Frontend phases proceed separately. Orders, inventory movements, purchasing, financial history, recipe costing, offline storage and dedicated caching are out of scope. Future orders must validate current prices and stock and perform atomic, idempotent decrements. Do not introduce these features now.

## Latest confirmed decisions

- Product owns nullable `purchasePrice`, `salePrice`, `imageKey`, `imageUrl`; neither configuration owns price or image. Sale price is required when menu membership is enabled; zero differs from null.
- Product and category soft deletion; active category names unique ignoring case and accents; product names may repeat. No synthetic default category; nullable categoryId; `Sin categoría` is a UI grouping, always last.
- Created and last-updated timestamps coincide at creation. Entity versions start at 1. Separate menu structure revision avoids stock/price changes invalidating order drafts.
- Independent nullable configurations; disabling preserves data. Inventory uses unit, pair, kg, g, l, ml; weights/volumes allow up to three decimals. Low stock is warning only.
- Full administrative menu includes unavailable items and empty categories; public menu excludes invisible items and empty categories. General products/categories lists use offset pagination; full product DTOs for administrative editing.
- All business database mutation requests must be idempotent; no business write route may ship without it. Use the existing auth security lifecycle; the generic replay mechanism must never persist credentials or session secrets. Decision 005 records the Access assessment.
- Images: JPEG, PNG and WebP, maximum 2 MB, bytes in R2, metadata in D1, stable server-managed URL on product. No storage provisioning or upload endpoint in BE-01.

## Context precedence

Use explicit project decisions and this feature specification before older general proposals. In particular, do not reintroduce `unitsPerServing`, top-level `isAvailable`, `isActive`, menu-owned price, cursor pagination, a mandatory category, or category deletion blocked solely because products reference it. Where a detail is an engineering default rather than a confirmed product decision, it is labeled as such. Report material conflicts rather than silently selecting behavior.
