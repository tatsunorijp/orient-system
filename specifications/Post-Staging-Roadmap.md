# Post-staging roadmap

Status: roadmap with completed and planned phases. BE-04 merged at develop `005fe985b3b1326a9756182fcd940196fc82b838`; FE-04.1 selected next. Baseline: develop `166220055979bf4e1f6b4895b79eea92e7935ef4`. Recorded on 2026-12-31 after the first Categories deployment. The operator reported that the deployment and practical acceptance objective were achieved; some technical staging checks could not be executed. This is not a claim of complete remote qualification. Keep the remaining checks in the private release record and the existing [staging runbook](../orient-system-be/documents/staging.md); require relevant evidence before production.

## Delivery order

| Order | Scope | Dependency |
| --- | --- | --- |
| BE-04 (merged) | Products API: CRUD, prices, stock, availability and filters | Existing Catalog persistence, Access and durable idempotency |
| FE-04.1 (active) | [Catalog UX refinements](../orient-system-management/specifications/catalog/phases/FE-04.1-Catalog-UX-Refinements.md) | Complete before FE-05; operator selected this phase before BE-05 |
| BE-05 | Media and R2 | Products API; explicit cross-resource recovery contract |
| FE-05 | Products Management | BE-04, BE-05 and accepted FE-04.1 interaction patterns |
| BE-06 | Menu API and ordering | Products, media and Catalog ordering invariants |
| FE-06 | Menu Management | BE-06; restore Menu as the default enabled tab when available |
| FE-07 | Integration and quality review | Complete Catalog vertical slices; evaluate release metadata and remaining qualification |

BE-04 has merged. The operator selected FE-04.1 next, then BE-05 and FE-05. This roadmap is not authorization to implement every item. Keep the existing phase review, PR-to-develop and manual release process. No backend product change is blocked on these UI refinements. Continue to update actual resource dependencies in Catalog invalidation as Products and Menu ship.

## Deferred operational work

- [Release identification](Release-Identification.md): one product release identifier with independently deployed component versions and build revisions. Target FE-07/release tooling.
- [Platform owner provisioning](../orient-system-be/specifications/access/Platform-Owner-Provisioning.md): plan in the next infrastructure/access cycle; decide the role hierarchy before implementing user management.
- [Existing quality backlog](orient-system-melhorias-pendentes.md) and [deferred full-stack automation](peding-automated-integration-tests.md) remain independent work. Do not treat a staging deployment as completion of missing technical tests.

This index is future context. Implement only the requested phase. Transfer accepted implemented behavior to permanent guides and tests, then retire its temporary specifications. No code, migration, configuration, release or authorization changes are implied by this document.
