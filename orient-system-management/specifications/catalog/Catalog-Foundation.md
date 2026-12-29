# Catalog foundation — navigation, contracts and cache boundaries

## 1. Delivery and visual scope

The Manager has one Catalog feature presented in Spanish as **Productos**. Use the existing protected shell and design system. Preserve the final approved tab order: **Menú → Todos los productos → Categorías**, with Menú as the final default once available. The V14 HTML confirms the Productos heading, Package icon, three labels and no required page subtitle. Inspect the latest approved Figma instances and tokens in Light and Dark before implementation; report any discrepancy instead of inventing a visual system.

**Temporary vertical-delivery policy proposed for this package:** because BE-03 is the only finished Catalog endpoint set, keep Menú and Todos los productos visible but disabled until their respective frontend/backend integrations are ready. Select Categorías as the only enabled tab during FE-03 and the initial FE-04 category-only delivery. FE-03 does not yet display real category data; provide a minimal, honest Spanish unavailable/coming-soon status (e.g. `La gestión de categorías aún no está disponible.`), not an empty-result claim. Do not show fake counts, demo rows, search, forms, action buttons or network errors implying an implemented service. FE-04 replaces this status with the actual category UI. When Products is available enable its tab; when Menu is available restore the approved Menú default. Keep the temporary selection rule easy to remove, without a feature-flag platform or a future-feature registry. Record the provisional choice and report it for user review.

The Figma masters/instances are the visual authority; V14 clarifies layout and interaction intent. The approved specifications and current backend contracts govern functionality. Do not copy V14's localStorage, demo data, HTML/JS, user profile, or its old description-inclusive category search. Preserve the actual Manager brand, Inicio and Mi Cuenta, not prototype-only restaurant names or profile placeholders. Keep reference files outside the repository. If Figma is missing or not inspectable, use the existing approved components and report exactly which visuals could not be confirmed; do not claim Figma fidelity without evidence.

## 2. Routing and shell integration

- Add one protected route `/products` (proposed English path consistent with `/dashboard` and `/account`). Keep React Router and the existing Configuration → SessionGuard → ProtectedLayout composition. Use the Catalog feature's public entry point; features must not import app/router internals. Add the single `Productos` navigation item using SidebarItem and existing Package glyph. Follow the existing `useNavigationLink` pattern, native anchor semantics and current-page indication. Reuse the same navigation for desktop, collapsed and mobile presentations. Preserve existing sidebar dimensions, brand and account placement.
- Add the exact `/products` path to `isProtectedPath`/`safeReturnTo`. Direct visits without a session use existing login/return flow. Revalidate the allowlisted path before return; strip query/hash when capturing a denied pathname and reject arbitrary external, encoded, protocol-relative, traversal, trailing-slash and unknown return destinations as currently required. Do not broaden the allowlist, add query-bearing redirect state or create separate routes per tab. Use local selected-tab state in FE-03. Native Back/Forward remains route-level.
- All active verified roles (`owner`, `admin`, `user`) may enter the Catalog and read its resources under BE-03. Only owner/admin may create/edit/delete categories in FE-04; user is read-only. Do not hide the entire Catalog from user. No write action is exposed in FE-03. Authorization remains server-owned. If a small role capability is introduced for FE-04, type it from auth's public contract, test all roles, and avoid creating a second policy system. Do not add unused role abstractions solely for future features.
- Use the existing `Tabs` primitive with controlled selection, semantic tab roles and existing keyboard behavior. Disabled tabs never activate via keyboard, pointer or invalid state. Keep accessible labels in Spanish. Preserve selected-state/focus visibility and reasonable narrow-screen wrapping/scroll within the intended component, without page-level overflow. Do not replace the component, add a new router or change shared Tabs behavior unnecessarily. The existing primitive mounts hidden tab panels: future query consumers must conditionally mount active read content or explicitly disable inactive observers; CSS `hidden` does not deactivate a query. Keep future operation/reconciliation ownership outside transient panels/editors.
- Reuse semantic tokens, typography, spacing and inherited theme. Keep the page heading and shell visually consistent with existing pages. No new full-page Storybook stories, no test-only production routes. Record exact Figma source names/IDs and verified visual decisions in the final report.

## 3. Feature structure

Start small. Suggested shape (adapt names to the existing standards):

```text
src/features/catalog/
  index.ts                  # public Catalog page and only necessary public contracts
  copy.ts                   # Spanish copy
  pages/CatalogPage.tsx      # page shell and controlled tab state
  api/categories.ts         # Category DTO, strict decoders, read request adapters
  queries/keys.ts           # unscoped resource key factories
  ... focused colocated tests
```

Only create files with concrete content. Keep page composition, wire validation and state ownership separated. Prefer small functions over generic repositories/classes. The route and shell are composed in app, not defined by the feature. Category boundary functions may be exercised through intercepted Fetch in tests, but do not mount a category query in the production FE-03 shell. Category forms, search/pagination UI, useQuery integration, keyed mutation consumers and resource invalidation belong to FE-04. Avoid creating empty modules or speculative Product/Media/Menu runtime services. Their backend persistence schemas exist, but their HTTP operations are not delivered in BE-03. No BE imports or runtime dependencies in the Manager. Use the backend contract as the reference, not a duplicate of backend business logic.

## 4. Category contract boundary

Source of truth at the current baseline: `orient-system-be/packages/contracts/catalog.ts`, `packages/catalog/values.ts`, `documents/API-Contract.md#categories`, OpenAPI and BE-03 tests. Read only relevant sections. The Manager uses local runtime decoders with unknown input, returning `undefined` for invalid responses, consistent with the current API client and Access decoder. Do not import backend Zod/Drizzle into Manager or add a validator dependency. Keep category fields explicit; no unchecked casts. If extracting any reusable validation, preserve the distinct Catalog vs Access UUID rules and existing behavior.

CategoryDTO (complete closed object):

| Field         | Wire contract                                                                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| id            | Catalog UUID, canonical lowercase output; versions 1–8 and RFC variant, Nil and lowercase Max per pinned Zod contract                     |
| name          | Trimmed nonempty name, maximum 100 UTF-16 units, no Cc/LS/PS, nonempty normalized key                                                     |
| description   | Trimmed nullable text, up to 1000 UTF-16 units; blank becomes null on server                                                              |
| sortOrder     | Nonnegative safe integer                                                                                                                  |
| version       | Positive safe integer                                                                                                                     |
| createdAt     | Valid UTC ISO datetime, supported D1 timestamp range and millisecond precision                                                            |
| lastUpdatedAt | Same timestamp rules; equals createdAt at version 1, otherwise nondecreasing                                                              |
| productCount  | Nonnegative safe integer; counts all active assigned products, not just enabled menu products; may change without category version change |

Use the actual schema semantics (including accepted timestamp precision/representation and special UUIDs); distinguish canonical server output from accepted request input. Do not impose invented ordering, uniqueness of productCount, page-total or timestamp conditions not in the backend response contract. Reject invalid calendar dates, precision that cannot be represented, unsafe integers, unknown/missing fields, incorrect nullability and malformed envelopes. Tests should use backend-equivalent examples and verify boundary cases. Preserve independent builds; do not change auth or shared transport unless a demonstrated defect requires a narrowly justified fix.

Read endpoints ready for FE-04:

| Method | Path                            | Input                        | Response                                                            |
| ------ | ------------------------------- | ---------------------------- | ------------------------------------------------------------------- |
| GET    | `/api/v1/admin/categories`      | optional q, offset, limit    | 200 `{ data: CategoryDTO[], pagination: { offset, limit, total } }` |
| GET    | `/api/v1/admin/categories/{id}` | valid Catalog UUID, no query | 200 `{ data: CategoryDTO }`                                         |

Implement only thin typed read request adapters (taking the configured `ApiClient`, typed query/ID, and AbortSignal) and decoders needed by FE-04. No network call runs on module load or during FE-03 page render. GET carries no body, key or caller-controlled headers; existing Fetch client handles credentials, origin, timeout, no-store, redirects, serialization and response errors. The feature adapter must follow documented inputs; reject invalid paths/queries before dispatch where appropriate. The existing callable API client validates JSON and decodes successes; do not add a second HTTP stack merely to enforce an exact GET status. Document any boundary limitations.

List query semantics:

- `q` is optional literal name-only substring (never description). Trim, omit a blank UI search, respect the 1000 UTF-16 limit and nonempty normalized key. Preserve literal internal spaces, quotes, `%`, `_`; backend performs its own normalization (NFD/remove marks/trim/lowercase/NFC) and sorting. Avoid duplicating search/sort/filter over server data or rewriting meaningful q semantics. Invalid nonblank inputs may be rejected locally or by the API with documented validation feedback; do not silently turn invalid input into a broad query.
- `offset` nonnegative safe integer, default 0; `limit` 10/25/50, default 25. Query strings canonical decimal; use existing URLSearchParams encoding. Keep returned pagination, including empty out-of-range page with a nonzero total, and don't infer total from `data.length`. The future list owns page correction (one-based UI page; safe offset `(page-1)*limit`).
- Detail and write envelopes are closed. Do not assume productCount remains constant across category version matches or replays.

Record the future write contracts without implementing a UI consumer or ordinary unkeyed mutation adapter. If needed to share exact types with FE-04, define narrowly typed input shapes; avoid unused wrappers and form validators in FE-03.

| Method | Path                            | Input                                                                                                                          | Success                     |
| ------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| POST   | `/api/v1/admin/categories`      | name required, description optional/null                                                                                       | 201 `{ data: CategoryDTO }` |
| PATCH  | `/api/v1/admin/categories/{id}` | expectedVersion positive safe integer plus at least one of name/description; omission preserves, null/blank description clears | 200 `{ data: CategoryDTO }` |
| DELETE | `/api/v1/admin/categories/{id}` | expectedVersion query, no body                                                                                                 | 204 empty                   |

FE-04 uses existing `useBlockingOperation()`/`prepareWrite` contract, not direct mutation Fetch or automatic retries. Version conflicts require review of current server data; no automatic expectedVersion replacement. Use documented stable error codes, not raw server messages. All mutations owner/admin only. A category deletion unlinks active products, changes affected product versions and timestamps and updates menu revision; creation also changes menu order. No optimistic updates by default.

## 5. Query-key foundation

Follow permanent `documents/state-management.md#resource-keys-and-dependencies` and `#session-scoped-refresh`. Establish small pure feature-owned key factories. Suggested shape:

```ts
const root = ["catalog"] as const;
const categories = [...root, "categories"] as const;
const categoryLists = [...categories, "list"] as const;
const categoryDetails = [...categories, "detail"] as const;
// categoryList(normalizedRequest) -> [...categoryLists, normalizedRequest]
// categoryDetail(id) -> [...categoryDetails, id]
```

Include every request-driving filter/identifier and page in the key; omit blank q consistently, normalize defaults so equivalent requests share a stable key, keep the input snapshot independent of mutable draft state, and canonicalize resource IDs where the contract permits. No auth secrets, session document, draft, idempotency key or response in query keys. Do not embed role or generation manually: FE-04's `privateQuery` prepends `["private", generation, ...featureKey]`. Unscoped feature keys are not raw QueryClient keys. Prove prefix matching, deterministic defaults, distinct filters/pages/details, no accidental overlap with other features and compatibility with privateQuery in tests. Do not start production reads to prove the convention. Do not create `invalidation.ts` until concrete dependencies are wired in FE-04; document planned sibling resource roots (`products`, `menu`) without building fake query factories for them.

## 6. FE-04 consumer requirements (handoff, not FE-03 implementation)

Preserve the approved FE-02 policy in `documents/blocking-operations.md` and `documents/state-management.md`:

- One local workflow owner above editor and tab lifetimes while the same work continues. Keep minimal affected resource prefixes/IDs and original verified scope outside the draft. No global registry, persistent recovery, duplicate private state or automatic mutation retries. If the workflow truly unmounts, refresh/review on return; memory-only recovery is an accepted limitation, not a durable guarantee.
- After confirmed create/edit/delete or replay, use feature-owned `queries/invalidation.ts` to cancel affected reads, await cancellation, recheck original auth scope, then invalidate affected scoped prefixes with active refetch. Inactive affected entries remain stale; unrelated entries stay intact. Don't double-refetch, don't recapture scope and don't invalidate all private queries. Include all list variants, relevant details and derived counts. Keep async errors scoped; do not reinsert removed cache entries. Observe query state and preserve last-known data safely if refresh fails.
- Initial conservative dependency map: category create → category queries and menu; category edit/delete → category, product (category labels/assignment/version), menu. Only implement dependencies for actually existing queries; extend in FE-05/06. Category list counts all assigned active products; product changes may affect category counts. The Catalog invalidator owns resource dependencies, never the selected tab. Active means an enabled query observer, not a visible panel.
- During retry recovery, preserve key/payload and do not repeatedly refresh. On cancellation, expiry, key conflict or transition to reconciliation, refresh relevant resources once under the original scope. Refresh for VERSION_CONFLICT, CATALOG_CONFLICT, NOT_FOUND and other contract-relevant conflicts (e.g. name conflict if current list review is useful). No refresh for pre-dispatch failures or validation unrelated to server state. Auth retirement discards private state. Successful GET/absent record is not proof that an uncertain write did not commit. Do not automatically resolve reconciliation. A failed read after confirmed success only retries GET; do not resend the write. No optimistic updates by default.
- Keep filters/pagination/draft separate from server cache. Preserve the user's input and avoid stale version substitution. FE-04 designs resource-specific review and page correction; maintain operation lifecycle and focus contracts. Do not anticipate Product, Media, Menu or Orders integrations.

See the existing FE-02 `resourceRefresh.test.tsx` CACHE-01…06 tests for demonstrated TanStack Query 5.108.9 behavior. They are permanent regression evidence; do not duplicate or weaken them.
