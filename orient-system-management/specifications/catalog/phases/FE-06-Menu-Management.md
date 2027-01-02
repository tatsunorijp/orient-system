# FE-06 — Menu Management

## Entry point

Implement on `feature-products/fe-06` from merged develop `0ae314d407f3924543f5c28599897f815b14a4be` (PRs #21 and #22). Follow root and Manager AGENTS.md. Read [Menu Management](../Menu-Management.md), [Menu Ordering and capacity feedback](../Menu-Ordering.md), [acceptance](../Testing-FE-06.md), and relevant permanent Manager architecture/state-management/blocking-operations/Design System/testing guides. The [BE-06 API](../../../../orient-system-be/documents/API-Contract.md#menu) is implemented; PR #22 adds the capacity code and approved one-button Alert handoff. Baseline published CI passed 489 Backend tests, 388 Manager Vitest, 92 Chromium (969 total), both builds and credential-free staging dry-run. No independent local rerun or remote release is implied.

## Implementation order

1. Inspect the existing Catalog workflow, shared keyed transport and query helpers, strict DTO adapters and DS components. Implement menu read adapter, private query and grouping/filter/draft helpers. Extend only exact keyed reorder contract and documented outcome mapping, including specific capacity code; preserve existing endpoints.
2. Enable default Menú with V14 grouped view, filters, counts, role gates and shared product actions/editors. Change workflow selection/resource logic so menu, products and categories share one coordinator and blocker without hidden observers. Extend targeted invalidation and authoritative refresh; preserve earlier phase behavior. Implement the approved capacity Alert across all applicable entry points.
3. Integrate local full reorder mode with pointer/keyboard/touch controls, immutable full payload/revision, cancel and same-key recovery. Use existing OperationFeedback and Catalog Toast. No numeric sortOrder in payload, no optimistic write or new coordinator. Test concurrency, stale receipts, failures and session retirement.
4. Verify actual Figma light/dark and supplied V14 HTML, adapting to existing DS. Use temporary external reference; do not commit prototypes or example data. If Figma is unavailable, report the missing evidence and use verified existing styling. Remove obsolete disabled-tab placeholder and genuinely unused implementation, not prior working flows.
5. Run focused regressions and full gate; document actual menu behavior, transport, error modal, dependency map, visual evidence and local integration. Update permanent architecture, state-management, blocking-operations, testing and affected DS documentation only. Keep active FE-06 specs through review. Report assumptions (category default on create, local cancel/no-op behavior, navigation strategy) and deviations.

## Pre-merge refinements

Exclude Markdown from mandatory formatting in both packages. Preserve accessible row labels at all widths. Use the presentational Image component and shared nonblocking private previews in both menu modes. Follow the [updated acceptance checks](../Testing-FE-06.md) before independent review.

## Verification

From orient-system-management:

```sh
pnpm check
pnpm build
pnpm build:storybook
pnpm test:e2e
```

Use isolated actual local HTTPS Backend/D1/R2 as described in acceptance. From root, pnpm --dir orient-system-be db:migrate if pending, then ./dev. No new BE-06 migrations. Check current local CURRENCY binding and private R2. Preserve gates; unchanged backend CI is sufficient for backend full regression; do not duplicate local full backend run unless an approved necessary backend change occurs. Do not weaken tests, increase timeouts to hide contention, or reset operator data.

## Exclusions and done

No FE-07, storefront/public UI, cache service, release identification, owner provisioning, user management, inventory movements, new dependencies without approval, backend source, migrations, CI changes, remote provisioning or deploy. Maintain current single-installation architecture, strict TypeScript, SOLID/KISS/DRY/YAGNI. Done when complete menu and reorder, shared CRUD, exact request and recovery behavior and approved one-button capacity modal are integrated and tested, all existing regressions pass, actual visual/integration evidence and limitations documented, and FE-07 handoff ready. Report any material contract conflict rather than silently changing it.

Do not commit, push, open/merge PRs or deploy automatically as part of implementation. Intended PR target develop.
