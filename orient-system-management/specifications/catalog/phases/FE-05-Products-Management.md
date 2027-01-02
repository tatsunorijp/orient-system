# FE-05 — Products Management

## Entry point and scope

Implement the next Catalog Manager vertical slice on `feature-products/fe-05` from merged develop `9f26a772140e40b6d677f94d0adf854a44a70687` (BE-05 PR #19). Follow root and Manager AGENTS.md. Read [product requirements](../Products-Management.md), [image workflow](../Product-Images.md) and [acceptance](../Testing-FE-05.md) first. Existing FE-04.1 conventions are binding. Read permanent state-management, blocking-operations, architecture, Design System, testing guides and Backend [API contract](../../../../orient-system-be/documents/API-Contract.md#products) on demand. Review actual Catalog, Auth, Operations and shared API boundaries. Use current approved Figma/HTML reference; report unavailable assets rather than invent verification.

## Implementation order

1. **Contract and query foundation:** extend the closed transport and strict product/media DTOs, request correlation, exact decimal helpers and operation-specific error classification. Implement private product list/detail and full category options, session-scoped dependency map and cancellation. Preserve categories and strict auth. No speculative generic API or new dependency.
2. **Product list and editor:** enable Todos; integrate server filters/pages and role-specific actions, form validation, independent menu/inventory configs, inline availability, create/edit/delete and sticky conflict/read-only UX. Reuse existing components and FE-04.1 loading/Toast workflow. Keep Menu disabled. Use actual verified Figma/HTML behavior, no demo data.
3. **Media vertical slice:** native safe image optimization/preview, authenticated bounded binary read, immutable multipart upload with its own key, separate product mutation key and explicit reference-safe cleanup. One logical workflow owner, no duplicate stage or competing modals. Test all ambiguous and known failure cases before combining with form.
4. **Integration and cleanup:** exercise product/category invalidation in both directions, session retirement, concurrent edits and tab transitions, continuous loading and current authoritative editor after write. Remove obsolete placeholder and duplicated/dead code only after migration to tested behavior. Do not remove category functionality. Add focused regression tests and real browser verification.
5. **Permanent documentation:** update architecture, state-management, blocking-operations, DS guide if contracts change and testing with actual implementation, decisions and evidence. Keep active FE-05 specs through review; update index for new permanent topics only when needed. No AGENTS changes without demonstrated need.

## Verification

From orient-system-management run focused tests then the existing full gate:

```sh
pnpm check
pnpm build
pnpm build:storybook
pnpm test:e2e
```

For actual local integration, use isolated local data and existing Backend/D1/R2 runtime. Apply pending local migrations using `pnpm --dir orient-system-be db:migrate` from root; start `./dev` as appropriate. Do not reset existing developer database. Existing BE CI covers unchanged backend; no unnecessary local backend full run. Preserve all gates and report actual tests/coverage if available, build sizes, visual evidence, local versus intercepted/remote evidence, pending manual checks. Reference BE-05 final CI: 403 Backend tests, 355 Manager Vitest, 86 Playwright and example staging dry-run passed; 844 total at reviewed commit e486525. No remote deployment or qualification implied.

## Exclusions and done

No BE-06/FE-06, public menu/order, inventory movements, receipts, product variants, pricing engines, media gallery, backend modifications, migrations, new dependency, global store/overlay manager, automatic retries, offline persistence, release identification, platform owner provisioning or CI changes. Report material API/design conflicts instead of silently changing rules. Engineering defaults (initial Todos tab, original-photo client resource bounds, category traversal safety cap and conservative cleanup behavior) should be validated and reported, not treated as prior operator decisions.

Done when real Products CRUD, all list/filter/role/form cases, optimized photo flow and safe independent idempotent operations work; FE-04.1 behavior preserved, no high/medium regression, acceptance and full gate evidence, permanent docs accurate, manual checklist ready and BE-06 handoff clear.

Do not commit, push, open/merge PRs, change protections, provision resources or deploy automatically. Intended PR target develop.
