# BE-06 — Atomic complete-menu ordering

Use [Menu API](Menu-API.md), [Models](Models.md), [Contracts](Contracts.md), [decision 004](../../documents/004-catalog-persistence.md) and [decision 005](../../documents/005-idempotency.md). This is a versioned full-order replacement, not a sequence of partial moves.

## Request contract

PATCH /api/v1/admin/menu/order, Content-Type application/json, one UUID Idempotency-Key, exact Manager Origin and active owner/admin. Use existing `reorderMenuInput` and `reorderMenuResponse` schemas.

```json
{
  "expectedOrderVersion": 7,
  "categories": [
    {
      "categoryId": "11111111-1111-4111-8111-111111111111",
      "productIds": ["33333333-3333-4333-8333-333333333333"]
    },
    {
      "categoryId": "22222222-2222-4222-8222-222222222222",
      "productIds": []
    },
    {
      "categoryId": null,
      "productIds": ["44444444-4444-4444-8444-444444444444"]
    }
  ]
}
```

The sequence of real category groups defines category order. Each productIds array defines that category's complete menu order. Every active category appears exactly once, including empty categories. Every active enabled menu member appears exactly once in its actual group, including unavailable and zero-stock members. Non-menu, deleted, unknown, foreign and misgrouped products are not valid members. Null is virtual, only last, required exactly when uncategorized enabled members exist; reject a redundant empty null group as an explicit engineering contract clarification. Empty catalog sends categories: []. Canonicalize IDs using the existing schema before checking duplicates; no duplicate JSON object keys including escaped spellings, duplicate group/product IDs, unknown fields, server-owned sortOrder, nonpositive/unsafe revision, query or partial reorder. Do not move products between groups, change configuration, edit fields or create/delete anything through reorder. FE-06 filters must never reduce the submitted full membership.

## Versioning and no-op

Check authorized replay **before** current orderVersion or membership. A fresh valid input must match the current positive expectedOrderVersion, even if its desired order looks identical. Reuse existing VERSION_CONFLICT for a stale order revision (409) and CATALOG_CONFLICT for a syntactically valid but nonmatching current membership/group set or lost guarded dependency (409). Invalid shape, repeated identities or invalid null placement is VALIDATION_ERROR (422); distinguish structural invalidity from current-state mismatch. Use existing stable error envelope and codes; no new generic conflict unless essential and justified.

Compute the requested logical sequence against current order sorted by (sortOrder, id), not merely against densely packed positions. A logically unchanged order is a guarded 200 no-op: same orderVersion, no entity or timestamp change and no business audit; store one replay completion. Sparse or tied existing positions alone are not permission to rewrite business data. When order changes, use deterministic server-owned positions in steps of 100 in the affected category sequence or affected product groups. Leave unaffected groups untouched. An entity whose stored position changes advances version and lastUpdatedAt once, no change to entities whose stored position remains identical. Category reordering alone must not increment the product versions of unchanged member positions. Product reordering cannot touch categories unless the category order changes. Use safe-integer arithmetic and monotonic timestamp policy; guard overflow. Advance menu singleton exactly once per effective reorder, even if both category and product order change. No version advance for no-op or stale/rejected operation.

A successful response is exactly:

```json
{ "data": { "orderVersion": 8 } }
```

A replay returns the original revision and success bytes even if later catalog activity changed them. It must not reconstruct success from current data. FE-06 will perform fresh authoritative GET after success/replay rather than treating the receipt as current menu state.

## Transaction boundary

Use existing guarded idempotency executor, a specific stable versioned operation descriptor (e.g. catalog.menu.reorder.v1), canonical semantic input including ordered arrays and expectedOrderVersion. Array order is significant; equivalent object field order is not. Keep current 24-hour completion retention, actor/installation/operation scope and recovery before reporting precondition failures. Authorize before replay, and inside the batch. Different input under the same live key conflicts.

Prefer a coherent bounded plan read of singleton, complete active category membership and complete active enabled menu membership including actual groups, persisted sortOrder, versions and relevant timestamps. Plan deterministic changed rows in a pure domain function. The single guarded D1 batch must prove:

1. Original authority, singleton revision and original complete category and enabled member sets (including groups and order), not just a matching count or revision. Guard exact IDs and relevant source versions/positions/timestamps for changed rows and proof dependencies. A same-count swap or move cannot pass.
2. Every write targets the intended active rows and original guarded state. Use exact expected changes and safe arithmetic. Preserve current name, description, stock, price, manual availability, media, configurations and unrelated rows. Do not overwrite concurrent unrelated changes with a stale full object.
3. Correct final membership, exact new order and changed entity metadata, unchanged required rows/dependencies, singleton revision/time, one business audit for an effective reorder, and strict replay completion. Use postconditions after audit to detect unexpected trigger effects. A no-op still guards the full current sequence and revision before recording completion.

Use a small set-based SQL strategy with parameterized JSON tuples/chunks and indexed lookups if appropriate, following the existing category unlink proof pattern in infrastructure/members.ts. Avoid one SQL statement per member and unbounded IN placeholders. Do not concatenate untrusted IDs into SQL. Use the existing batch compiler's actual emitted-size, binding, row and statement checks; no changes to its safety budgets. Verify exact expected rows and final values. A failure in any step, audit, postcondition or replay insertion rolls back everything. Handle ambiguous acknowledgements by authorized lookup; no automatic new business action or multi-batch partial reorder.

Concurrent category create/delete, product create/delete, enable/disable or group move bumps the singleton through existing paths. They must invalidate stale order plans, even if the membership returns to the same count. A price/name/image/stock/manual availability change alone does not bump orderVersion. Reorder must preserve such fields. A race changing a guarded entity can cause safe CATALOG_CONFLICT, without pretending that an unrelated edit changed the menu revision. A concurrent identical-key winner replays once, not a second effect. No new order lock, durable object, queue, transaction framework, client-calculated sortOrder or optimistic update.

## Membership admission

Use the [complete-menu count](Menu-API.md#complete-menu-capacity) only for a net addition. A group move can change `orderVersion` without adding a member. After authorized replay lookup and any required entity version check, test for space in the existing order read. A known full menu gives `422 MENU_CAPACITY_EXCEEDED` before dispatch. Repeat the same bounded predicate with the singleton and tail guards inside the business batch. Even a change that fills the menu without advancing the revision must fail the guard.

Two distinct additions competing for the last place can commit at most one effect. Reconcile a recorded winner before returning `409 CATALOG_CONFLICT` for lost admission. Rejection leaves entity state, configurations, singleton, audit and completions unchanged. A successful addition advances the singleton exactly once. Reorder itself retains the complete membership proofs and its existing 503 limits.

## Bounds and scalability

The existing normal JSON body limit is 8192 bytes; a complete reorder can exceed that even in a moderately sized restaurant. Do not increase the global cap. Proposed engineering starting point: a route-specific **128 KiB (131,072 UTF-8 bytes)** maximum only for PATCH /admin/menu/order, checked against actual stream length including absent or false Content-Length. Preserve JSON media type checks, duplicate-key scanning and bounded parsing. Reject oversized input with 413 before plan/effects. Inspect the current managerPolicy and multipart exceptions and avoid permissive path-prefix bypasses. Test unrelated routes still cap at 8192 bytes, media limits remain unchanged, and wrong methods/paths do not receive the reorder allowance. Document the actual chosen limit with measured representative and maximum plans, not a new unapproved restaurant product limit.

Independently bound input cardinality, snapshot reads and compiled proofs to the existing D1 executor budgets: 64 statements, 100 bind values per statement, 1024 total, 64 KiB per bound string, 512 KiB total string bindings, 10,000 direct rows per step and 20,000 total for a change, plus existing SQL-byte ceilings. Use the actual compiler and safe chunk sizing. The real feasible menu may be smaller due to tuple sizes, versions, proofs and audit overhead. Show query plans and realistic capacity; reject excessive plans with sanitized 503 before dispatch, never truncate or split a logical reorder across transactions. Do not claim a size is supported merely because it fits the HTTP cap. Bound complete GET work as described in Menu API. Report any mismatch between readable and reorderable size and the safe operator behavior; avoid silently changing business semantics.

Prefer no new schema/migration: category and product sort positions and the menu_order singleton already exist. Add only a measured, justified index or additive migration if the actual plans require it, with fresh and populated upgrade tests. Never rewrite 0000–0008 or reset developer data.

## FE-06 integration contract

Document the exact new keyed endpoint, body size, success revision and error classifications for the Manager transport. The future frontend keeps one local complete reorder draft with the original revision, supports cancel and keyboard ordering, disables competing mutations during reorder, and uses the existing immutable same-key retry, stale warning, shared LoadingModal and fresh post-write menu read. Its filtered visual view must not change membership. No FE implementation now.

Future FE-06 dependency map: all category CRUD -> categories/options/products/menu; all product CRUD -> products/categories/menu (options only on category change); inline availability -> products/menu; reorder -> menu, category/product lists and details because sortOrder/version can change (options may be omitted if option ordering remains normalized name and values unchanged). Cancel affected reads before targeted invalidation under the original Auth scope. No global cache reset, hidden observer or historical receipt as current state.
