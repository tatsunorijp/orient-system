# BE-03 — Context cleanup and paste-ready documentation updates

Baseline: main `2fca29b0a62027fe10b5de16a8ede6f470e0d1e9`. BE-01 and BE-02 are merged. All text below is in English for the repository. Copy only the replacement blocks into the indicated files. Keep other sections unchanged unless explicitly replacing the whole file. Apply the updates on the new BE-03 branch after checking your local working tree. Do not copy this handoff document into the active specifications directory.

## 1. Files to remove

These four tracked temporary BE-02 specifications can be retired once the updates in section 2 are applied. Their permanent decisions are in `orient-system-be/documents/005-idempotency.md`, `004-catalog-persistence.md`, `API-Contract.md`, and `testing.md`; their behavioral cases remain in the real test suites. The merged Git history retains the complete original material. If there are local-only changes, review and preserve them before deleting.

```text
orient-system-be/specifications/catalog/phases/BE-02-Idempotency.md
orient-system-be/specifications/catalog/Idempotency.md
orient-system-be/specifications/catalog/Testing-BE-02.md
orient-system-be/specifications/catalog/Development-Workflow.md
```

Do not remove `Models.md`, `Contracts.md`, `Testing.md`, the catalog index, permanent documents, AGENTS.md, any migrations/snapshots, idempotency source or tests. No Manager files need to be added, edited or removed for this phase. No archive directory in the active repository. Keep all new BE-03 context until review.

## 2. Manual documentation updates

### A. Replace the whole `orient-system-be/specifications/catalog/README.md`

```markdown
# Catalog — implementation context

## Purpose and scope

Catalog supports independent restaurant installations: one product can be a menu item, an inventory item, both, or neither. It supplies the Manager and, later, the public storefront. This specification is the current catalog-specific source of truth. It supersedes conflicting catalog sections of `specifications/all/Models.md` and `API.md`; non-catalog decisions remain untouched. It does not authorize work outside the selected phase.

## Read by task

| File | Use |
| --- | --- |
| [BE-03 — Categories API](phases/BE-03-Categories.md) | Current phase, scope and acceptance gates |
| [Categories API](Categories-API.md) | Category routes, behavior, persistence, security and transactional rules |
| [BE-03 tests](Testing-BE-03.md) | Category acceptance matrix |
| [Models](Models.md) | Domain objects, persistence and invariants |
| [Contracts](Contracts.md) | Zod input/output schemas and endpoint boundaries |
| [Testing](Testing.md) | Catalog regression index |

Read the root and backend AGENTS.md first. Consult the backend README and permanent documents only as relevant. Use [decision 004](../../documents/004-catalog-persistence.md) for persistence, [decision 005](../../documents/005-idempotency.md) for durable idempotency, the [API contract](../../documents/API-Contract.md) for exposed operations and the [testing guide](../../documents/testing.md) for verification. Do not expand AGENTS.md into a second feature specification or inspect unrelated Manager references.

## Roadmap

BE-01 and BE-02 are complete. BE-03 is the active implementation phase. The following roadmap describes planned scope, not a claim that later endpoints exist.

| Phase | Status | Scope |
| --- | --- | --- |
| BE-01 | Complete | Domain models, database schema/migrations, contracts and validation |
| BE-02 | Complete | Durable idempotency, guarded atomic writes, replay and 24-hour default retention |
| BE-03 | Active | Categories API, counts, normalized name-only search, nullable unlinking and soft deletion |
| BE-04 | Planned | Products API, full administrative DTOs, filters, offset pagination, versioning |
| BE-05 | Planned | Media operations, R2 bindings and recovery, product image association |
| BE-06 | Planned | Administrative/public menu, atomic ordering and backend quality review |

Frontend phases proceed separately. Orders, inventory movements, purchasing, financial history, recipe costing, offline storage and dedicated caching are out of scope. Future orders must validate current prices and stock and perform atomic, idempotent decrements.

## Latest confirmed decisions

- Product owns nullable `purchasePrice`, `salePrice`, `imageKey`, `imageUrl`; neither configuration owns price or image. Sale price is required when menu membership is enabled; zero differs from null.
- Category search matches normalized name only, ignoring case and accents; description remains editable and returned, but is not searchable. Product and category soft deletion; active category names unique ignoring case and accents; product names may repeat. No synthetic default category; nullable categoryId; `Sin categoría` is a UI grouping, always last.
- Created and last-updated timestamps coincide at creation. Entity versions start at 1. Separate menu structure revision avoids stock/price changes invalidating order drafts.
- Independent nullable configurations; disabling preserves data. Inventory uses unit, pair, kg, g, l, ml; weights/volumes allow up to three decimals. Low stock is warning only.
- Full administrative menu includes unavailable items and empty categories; public menu excludes invisible items and empty categories. General products/categories lists use offset pagination; full product DTOs for administrative editing.
- All Catalog database mutation requests must use durable idempotency. Authenticate and authorize before replay; use the same key and semantic input for an uncertain retry within retention. Never persist credentials or session secrets. Decision 005 records the Access assessment and accepted cross-release compatibility limitation.
- Images: JPEG, PNG and WebP, maximum 2 MiB, bytes in R2, metadata in D1, stable server-managed URL on product. Upload and storage integration belong to BE-05.

## Context precedence

Use explicit project decisions and this feature specification before older general proposals. Do not reintroduce `unitsPerServing`, top-level `isAvailable`, `isActive`, menu-owned price, cursor pagination, a mandatory category or category deletion blocked solely because products reference it. Where a detail is an engineering default rather than a confirmed product decision, it is labeled as such. Report material conflicts rather than silently selecting behavior.

Retire completed phase-specific specifications only after their lasting decisions and test requirements are preserved in permanent documentation and tests. Keep current models, contracts and the regression index while Catalog development continues.
```

### B. Update `orient-system-be/specifications/catalog/Testing.md`

Replace the first three bullets (immediately after the title) with:

```markdown
- [Backend verification](../../documents/testing.md) describes the suites, including the shared idempotency acceptance coverage, and the full gate. Run `pnpm test:idempotency` for focused infrastructure regression.
- [BE-03 acceptance matrix](Testing-BE-03.md) covers the production Categories API, reads, guarded writes and endpoint-specific idempotency.
- The models, persistence and contract regression matrix below remains applicable to all later Catalog phases.
```

In the table row currently titled `Deferred write rules`, replace its label and content with:

```markdown
| Write rules | Validate merged states with shared domain policies. Each implemented mutation must enforce cross-table invariants, active references, versions, ordering, atomic audit and idempotency; prove these with real D1 integration tests. Do not claim deferred endpoints are implemented. |
```

Keep the other rows and coverage/migration sections unchanged. This file is not a temporary BE-02 acceptance matrix.

### C. Update `orient-system-be/documents/testing.md`

Under `## Catalog and idempotency verification`, replace only the first paragraph (the one linking to `Testing-BE-02.md`) with:

```markdown
`pnpm test:idempotency` selects the six idempotency suites and [migration tests](../tests/catalog-migrations.test.ts). Use `pnpm test tests/idempotency.test.ts` for pure policy feedback without starting Wrangler or `pnpm test:idempotency -t DB-10` to focus on a particular case. See [decision 005](005-idempotency.md) for the durable contract and the [Catalog regression index](../specifications/catalog/Testing.md) while Catalog development is active.

The shared write regression must continue to cover canonical keys and fingerprints, strict bounded snapshots, independent actor/operation/installation scopes, replay before resource/version checks, concurrent winners and conflicting payloads, exact single- and multi-row assertions, guarded no-ops, typed preconditions, transactional postconditions, complete rollback on audit or completion failure, recovery after real commit with lost acknowledgement, corrupt-record denial, reauthorization before replay and at write boundaries, 24-hour expiry and bounded cleanup, execution budgets and fresh/populated migration compatibility. Preserve the existing behavioral tests, not just coverage percentages. The accepted release-compatibility limitation is documented in decision 005.
```

Keep the existing bullets, including all links to real test files. After the last bullet of this section, before `## Staging validation`, append:

```markdown
During development, run focused suites first and the measured CI-equivalent gate once on the final tree. Reuse compatible installed dependencies, the pnpm store and ignored Wrangler tooling caches. The local synthetic demo database can persist for manual exploration; automated tests must not share it or reuse mutable state from a previous run. Consider immutable, version-keyed test snapshots only if measured startup/migration overhead justifies the complexity; migration acceptance must still apply the actual migration history to fresh and earlier schemas.
```

The BE-03 implementation should add actual new suite links and commands after they exist. Do not add fictional filenames or claim a new suite passes before implementation.

### D. Update `orient-system-be/specifications/catalog/Contracts.md`

Replace the title and opening paragraph only (before the following section) with:

```markdown
# Catalog — boundary contracts

Use the existing strict Zod schemas and inferred types in `packages/contracts/catalog.ts`. BE-01 established the models and contracts; BE-02 established the shared idempotency infrastructure. Register and advertise each HTTP operation only in its implementation phase. Preserve existing Access behavior, error envelopes and compatible response schemas. Test JSON Schema conversion using the installed Zod version and describe refinements not expressible in JSON Schema. The active BE-03 category contract is defined in [Categories API](Categories-API.md); other endpoint contracts remain planned until implemented.
```

In the last paragraph about idempotency, replace the sentence starting `BE-02 specifies/implements this` through the end of the paragraph with:

```markdown
Use the implemented shared write port and policy in [decision 005](../../documents/005-idempotency.md). Do not ship a Catalog business mutation without it. Existing Access/session operations require separate safe treatment; never store credentials or tokens in generic replay records. Register stable applicable business conflict errors and OpenAPI operations only when implementing the corresponding endpoint. Preserve the existing error envelope and authentication behavior.
```

Keep the earlier sentences in that paragraph specifying the nine keyed mutation routes, 24-hour retention, actor scope, replay precedence, atomicity and R2 recovery. Do not change the actual DTO definitions or later endpoint table manually.

In the list query paragraph, replace the sentence starting `Categories: ` with:

```markdown
Categories: `q?` (name substring only, trim/case/accent-insensitive; description is not searched), offset/limit same as products; normalized name then ID as the default administrative list order.
```

Keep the existing query validation bound and all other pagination rules.

### E. Update `orient-system-be/specifications/catalog/Models.md`

Replace the outdated final sentence `Do not add catalog idempotency table in this phase; its transactional design is BE-02.` with:

```markdown
The shared idempotency tables and transactional write design were implemented in BE-02; use [decision 005](../../documents/005-idempotency.md) for every Catalog mutation. Preserve the established schema, migrations and invariants. Introduce additive persistence changes only when required by the active phase and prove populated-data compatibility.
```

Keep all Product/Category fields and other business rules unchanged. In the Categories and ordering section, clarify that category search uses the existing normalized name key only. No normalized description key or search migration is needed.

### F. Optional small `orient-system-be/AGENTS.md` adjustment

The final paragraph still recommends `pnpm check` plus coverage. To align the permanent instructions with the approved nonduplicated workflow, replace that paragraph with:

```markdown
Follow the [backend testing guide](documents/testing.md) for the pinned toolchain, focused tests and CI-equivalent verification. Use isolated local resources and avoid running the full test suite twice. Follow the [staging runbook](documents/staging.md) for target checks and deployment. Keep CI validation credential-free. See [README](README.md) for setup and operator safeguards, [Architecture §§2–4](../specifications/all/Architecture.md) for boundaries and the [Manager API contract](documents/API-Contract.md) for exposed HTTP operations.
```

No other AGENTS.md rewrite is needed.

## 3. Files the Codex should update after implementation, not manually before it

- `orient-system-be/documents/API-Contract.md`: add the actual five category operations, role policy, JSON/query inputs, idempotency header, 201/200/204 responses, error registry and route-specific CORS; retain the original Access reference. Remove obsolete statements that no business routes exist only after routes are registered.
- `orient-system-be/documents/004-catalog-persistence.md`: record the implemented query/search representation, ordering semantics and any independently justified migration changes, actual atomic adoption and any new persistent field. Keep other decisions.
- `orient-system-be/documents/005-idempotency.md`: update the BE-03 adoption/example references only where the real adapter adds a lasting requirement or replaces an implementation limitation. Keep the durable guarantees and the cross-release decision.
- `orient-system-be/documents/testing.md`: link actual category suites/aliases and any newly required staging verification. The permanent section above should already be updated before removing old specs.
- Catalog `README.md`, `Contracts.md`, `Models.md`, `Testing.md`: align phase notes with actual implementation, maintain future scope and current tests. Do not mark BE-03 complete until review/approval.
- Existing source, OpenAPI, errors, schema and migration metadata as required by the active specification. Do not manually edit these just to prepare context.

## 4. Check references after cleanup

After copying the new context files and applying updates, run from the repository root:

```sh
git grep -n -E 'BE-02-Idempotency\.md|Testing-BE-02\.md|Development-Workflow\.md|\]\(Idempotency\.md\)|catalog/Idempotency\.md' -- '*.md' || true
git status --short
```

Review any remaining references; fix relevant broken links and preserve unrelated/historical text. The old BE-02 material remains recoverable in Git. Run the normal formatter on changed repository Markdown if necessary using the pinned backend tooling, then the complete BE-03 gate at implementation completion. Do not delete migrations, tests or user data. Do not commit or push automatically.
