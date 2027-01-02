# Post-staging roadmap

Status: roadmap with completed and planned phases. BE-04, FE-04.1, BE-05, FE-05 and BE-06 (including PR #22) are merged; completed baseline develop `0ae314d407f3924543f5c28599897f815b14a4be`. FE-06 is active. Baseline: develop `166220055979bf4e1f6b4895b79eea92e7935ef4`. Recorded on 2026-12-31 after the first Categories deployment. The operator reported that the deployment and practical acceptance objective were achieved; some technical staging checks could not be executed. This is not a claim of complete remote qualification. Keep the remaining checks in the private release record and the existing [staging runbook](../orient-system-be/documents/staging.md); require relevant evidence before production.

## Delivery order

| Order | Scope | Dependency |
| --- | --- | --- |
| BE-04 (merged) | Products API: CRUD, prices, stock, availability and filters | Existing Catalog persistence, Access and durable idempotency |
| FE-04.1 (merged) | [Catalog interaction conventions](../orient-system-management/documents/architecture.md#catalog-workflow) | Complete before FE-05 |
| BE-05 (merged) | [Media and R2](../orient-system-be/documents/006-media-recovery.md) | Products API; durable cross-resource recovery |
| FE-05 (merged) | [Products Management](../orient-system-management/documents/architecture.md#catalog) | BE-04, BE-05 and accepted FE-04.1 interaction patterns |
| BE-06 (merged) | [Menu API and ordering](../orient-system-be/documents/API-Contract.md#menu) | Products, media and Catalog ordering invariants |
| FE-06 (active) | [Menu Management](../orient-system-management/specifications/catalog/phases/FE-06-Menu-Management.md) | BE-06; restore Menu as the default enabled tab when available |
| FE-07 | Integration and quality review | Complete Catalog vertical slices; evaluate release metadata and remaining qualification |

BE-06 and its capacity-error refinement have merged. FE-06 is the active implementation; FE-07 follows. The completed phase context was retired; refer to permanent guides, tests and the Git baseline for historical requirements. This roadmap is not authorization to implement every item. Keep the existing phase review, PR-to-develop and manual release process. No backend product change is blocked on these UI refinements. Continue to update actual resource dependencies in Catalog invalidation as Products and Menu ship.

## Deferred operational work

- [Release identification](Release-Identification.md): one product release identifier with independently deployed component versions and build revisions. Target FE-07/release tooling.
- [Platform owner provisioning](../orient-system-be/specifications/access/Platform-Owner-Provisioning.md): plan in the next infrastructure/access cycle; decide the role hierarchy before implementing user management.
- [Existing quality backlog](orient-system-melhorias-pendentes.md) and [deferred full-stack automation](peding-automated-integration-tests.md) remain independent work. Do not treat a staging deployment as completion of missing technical tests.

This index is future context. Implement only the requested phase. Transfer accepted implemented behavior to permanent guides and tests, then retire its temporary specifications. No code, migration, configuration, release or authorization changes are implied by this document.
