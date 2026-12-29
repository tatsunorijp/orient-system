# FE-02 — Operation Lifecycle & Loading

## Objective

Provide the reusable client-side operation lifecycle for future Catalog writes. FE-01 delivered presentation-only primitives; BE-02/03 delivered durable keyed category mutations. FE-02 connects those contracts without implementing a production Catalog route or a category CRUD consumer. FE-03 adds navigation and Catalog foundation; FE-04 integrates Categories with real endpoints. FE-05/06 adopt the same guarantees for Products/Media/Menu, with separate media-specific transport/recovery design later.

## Read first

- Root and Manager AGENTS.md; Manager README.
- Manager `documents/state-management.md` (private queries/mutations, authentication, browser tabs), `documents/architecture.md`, `documents/design-system/README.md` (LoadingModal), `documents/testing.md`.
- [Lifecycle contract](../Operation-Lifecycle.md), [acceptance tests](../Testing-FE-02.md).
- Backend `documents/005-idempotency.md` (guarantee, retention, release compatibility and category adapter), `documents/API-Contract.md` (idempotent requests, CORS, categories and errors). Do not inspect unrelated backend internals unless a concrete contract question requires it.
- Manager `src/shared/api/{client,transport,context}.ts`, `client.test.ts`; `src/features/auth/{privateOperations,sessionLifecycle,sessionSync,index}.ts`, `hooks/useSession.ts`, `api/session.ts`, existing auth tests; `src/app/router/SessionGuard.tsx`; `src/design-system/Modal.tsx`, relevant dialog tests and existing `e2e/fixtures.tsx`, `e2e/caller.ts`, `playwright.config.ts`.

## Implementation sequence

1. Inventory current transport/auth/dialog contracts. Define a small logical request representation, error classification and operation transitions. Use focused pure tests for invariants and time boundaries.
2. Add the opt-in keyed-write transport extension and validate method/header/immutable request/status contracts. Preserve ordinary Access and GET call sites and existing HTTP behavior. Reuse the existing 15-second default timeout.
3. Implement session-bound, caller-owned operation coordination with immediate duplicate protection, bounded attempts, explicit retry and cleanup. Reuse current private operation guards; extend narrowly if per-attempt signal or session scope checking is required. Test deterministic races and session retirement.
4. Compose existing LoadingModal and Alert outside the design system; test retry/cancel and focus using the existing isolated browser fixture. No production demo route, no application-level mock data. Document consumer responsibilities for FE-04.
5. Establish [feature-owned resource refresh](../../../documents/state-management.md#server-state) with the [blocking consumer](../../../documents/blocking-operations.md#consumer-example). Verify the pinned Query behavior and [CACHE-01 through CACHE-06](../../../documents/testing.md#resource-refresh-integration) using the existing Operations and Auth APIs in tests. Leave Catalog key conventions to FE-03 and concrete category dependencies to FE-04.
6. Run full verification, inspect the final diff, update permanent state management, API/operation and testing guidance. Retain FE-02 specs until review.

## Scope exclusions

No new Catalog routes, sidebar entries, categories/product/menu screens, real mutation integration into existing login/account, media multipart/R2, backend changes, offline queue, localStorage for operation data, generic global state library, retry worker, service worker, design-system rewrite, additional CI/quality-gate project, automatic commits or deployment. Existing login/logout semantics are security-sensitive and must not become generic keyed operations. Do not require Figma/HTML again: FE-01's approved components are the visual baseline. Reopen a visual reference only for a concrete discrepancy.

## Done when

- Stable UUID and immutable request per logical operation, opt-in transport, strict response acceptance, same-key explicit retry, finite waiting and no stale commit are demonstrated.
- Authorization, session retirement, cleanup, current-generation-only commit, and no persistence remain intact.
- Unknown outcomes are never presented as confirmed failure/no effect. Cancel dismisses recovery, not a server transaction; the caller gets an explicit reconciliation obligation.
- An obsolete initial or background GET cannot overwrite a newer result. Only affected resources refresh under the originating verified session. A read failure preserves confirmed success and an empty read preserves unresolved review across editor lifetimes.
- The real components block interaction, dismiss loading on settlement, allow only appropriate retry, and restore useful focus. No production Catalog route or fake persistence.
- All existing tests and focused new acceptance cases pass; Manager build, Storybook build and Playwright pass; permanent docs identify actual behavior and limits. Existing coverage/quality settings unchanged. Report local environment workarounds separately from official CI. PR targets develop after FE-01 integration.
