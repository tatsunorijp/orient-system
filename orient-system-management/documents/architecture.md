# Manager architecture

## Stack and boundaries

The Manager is a responsive React SPA built with strict TypeScript, Vite, Tailwind CSS and pnpm. The [design system](design-system/README.md) supplies reusable UI, icons and themes. See [technical decisions](decisions.md) for the reasons behind these choices and the status of planned integrations.

Use the same codebase for independent restaurant installations. Keep installation settings configurable and data isolated. The backend owns business rules and private data. Use versioned API contracts. Do not access D1, R2, Better Auth internals or backend implementation modules directly.

## Package layout

```text
orient-system-management/
├── AGENTS.md
├── README.md
├── documents/
├── specifications/
├── package.json
├── pnpm-lock.yaml
├── .storybook/
├── e2e/
├── config.example.json
└── src/
    ├── app/
    ├── design-system/
    ├── features/auth/
    ├── features/catalog/
    ├── features/operations/
    ├── shared/
    ├── main.tsx
    ├── styles.css
    └── test-setup.ts
```

Keep development guidance in `documents/` and temporary feature context in `specifications/`. Neither directory supplies runtime assets. Keep tooling scoped to the Manager. Confirm tooling changes before introducing a root workspace or shared package.

### Source responsibilities

Create directories as needed. The [auth feature](../src/features/auth/index.ts) owns sign-in, session lookup, sign-out, their decoders, the session query and the login and account pages.

| Area                | Responsibility                                                            |
| ------------------- | ------------------------------------------------------------------------- |
| `app`               | Composition root, router, providers, application layouts and route guards |
| `features`          | Pages, feature UI, presentation logic, API operations and feature models  |
| `design-system`     | Semantic tokens, themes, reusable visual primitives and components        |
| `shared`            | Generic HTTP, configuration, utilities, generic hooks and types           |
| `assets` / `public` | Bundled or directly served static assets, respectively                    |

## Feature structure

```text
features/catalog/
├── api/
├── components/
├── hooks/
├── pages/
├── queries/
├── images.ts
├── productCopy.ts
├── copy.ts
└── index.ts
```

A small feature can start with a few files. Pages compose UI and bind feature hooks. Visual components render props and emit events. Hooks coordinate UI behavior and queries. API modules own endpoint-specific calls and DTO mapping. Introduce pure model functions when logic warrants it. Do not force a ViewModel class, repository interface or use-case layer for every feature.

Expose a deliberate public entry point for each feature. Avoid circular dependencies and direct imports of another feature's internals. Extract shared code only when it is genuinely generic. Keep API contracts stable as features grow. Avoid premature microfrontends, custom event buses, universal repositories and speculative shared packages.

## Dependencies

```text
app ────────────> features
 │                   │
 ├──> design-system <┤
 └──> shared <──────┘
         ^
         └── design-system (generic utilities only)
```

Shared code cannot depend on features, app or design-system. Design system cannot depend on app, business features or feature-specific API. Features never depend on app. The app composes features. Use public feature APIs when another feature genuinely needs them. Do not use global barrels as a workaround for boundaries.

[ESLint](../eslint.config.js) checks static imports and re-exports, including types and matching aliases. It blocks backend modules in Manager source, app imports in features, UI and feature dependencies in shared code, and application, transport, configuration, routing and query imports in the design system. App code uses feature entry points. App and feature code import UI from the design system entry point. Review cross-feature, dynamic and transitive dependencies manually.

## Navigation and composition

[Startup](../src/main.tsx) starts the theme controller before rendering and creates one in-memory QueryClient per app instance. [App](../src/app/App.tsx) composes both providers with React Router's BrowserRouter and nested outlets. A root error boundary offers a fresh render after an unexpected failure.

- `/` replaces the history entry with `/dashboard`. Unknown paths offer a dashboard link without loading installation settings or calling the API.
- `/login` sits inside Configuration and outside SessionGuard. A direct visit checks the cookie before showing the form. An existing session or successful sign-in replaces login with the [allowlisted destination](../src/app/router/paths.ts). Accept only exact `/dashboard`, `/products` and `/account` paths. Strip search and hash when capturing a protected pathname and validate the destination again on return. Fall back to the dashboard.
- [SessionGuard](../src/app/router/SessionGuard.tsx) waits for [verified access](state-management.md#authentication-boundaries) before mounting the protected shell. A confirmed denial replaces the protected entry with login. Only a safe path and expiration flag may enter history state. The router passes the verified query result through its outlet to the layout and account page. Navigation between protected siblings preserves the shell and uses the same profile.
- The dashboard contains a heading and working navigation. The [responsive shell](../src/app/layouts/ProtectedLayout.tsx) adapts SidebarItem and the profile anchor with `useHref`, `useMatch` and `useLinkClickHandler`. The profile opens the account directly. The collapsed avatar keeps a link name and title. The mobile disclosure closes on navigation or Escape and returns focus to its toggle. Preserve native anchor behavior for modifier clicks.
- The [account page](../src/features/auth/pages/AccountPage.tsx) shows name, email and localized role from the session. It performs no additional profile read or write. The binary theme switch reflects the resolved OS or saved theme and sets an explicit light or dark preference through the [theme controller](design-system/README.md#themes). Sign-out targets the current session.
- Keep Spanish UI strings in [application copy](../src/app/copy.ts) and the owning feature's copy module. The public config has no display name. Use the generic Manager identity, shortened to Orient System in the desktop sidebar. Keep customer names and sample profiles out of application code.

### Catalog

The [Catalog entry point](../src/features/catalog/index.ts) exposes the page and localized copy. The protected shell owns the single **Productos** link with the Package icon between Inicio and Mi cuenta in expanded, collapsed and mobile navigation. Verified owners, admins and users can open `/products` and have read access under the [category](../../orient-system-be/documents/API-Contract.md#categories) and [product](../../orient-system-be/documents/API-Contract.md#products) contracts. Only owners and admins may write. The server enforces permissions.

The [page](../src/features/catalog/pages/CatalogPage.tsx) owns local selection in the controlled Tabs component. Keep the order **Menú → Todos los productos → Categorías**. Open Menú initially. All three tabs are available even after a menu read error. [CatalogRoute](../src/app/router/SessionGuard.tsx) passes the verified role from the existing outlet. The Pencil action opens an editor for owners and admins. The Eye action opens a fresh authorized detail for read-only users. Show category details and product counts or the complete product including purchase cost, private photo and preserved settings. Omit the form, footer actions and internal metadata. Escape and Close dismiss it. The same inspection path remains available when the workflow blocks changes. The workflow also verifies the current Auth scope and role at write admission. Back and Forward navigate between routes.

The paired Categorías frames (61:49658 and 61:50351) set the heading, tab widths of 116, 184 and 132 px and the 20 px gap before content. The [page styles](../src/features/catalog/pages/catalog.css) let labels wrap within the tablist on narrow screens. Keep the shared shell, inherited colors and component focus and disabled states.

The list instances (61:49714 and 61:50407) use a 320 px search control, 194 px action, 44 px headers and 72 px minimum rows. Use the Shapes glyph in a 40 px muted tile. Long text wraps. The named table contains horizontal overflow. Below 48 rem the page owns vertical scrolling. Desktop retains a bounded table and sticky headers. The create and edit dialogs (61:50073, 61:50766, 61:51459 and 61:52358) use a 600 px width and 536 px desktop fields. Use the outlined danger variant for deletion. The shared Alert keeps its current close button and action order in place of the older confirmation symbol. Render it as a sibling of the editor so Escape only closes the confirmation. Use the same [floating success Toast](design-system/README.md#floating-success-toast) after create, edit and delete. Its position is relative to the viewport even while the editor remains open.

#### Catalog workflow

[CatalogPage](../src/features/catalog/pages/CatalogPage.tsx) mounts [useCatalogWorkflow](../src/features/catalog/hooks/useCatalogWorkflow.ts) above the tab panels, editor and confirmation. The workflow combines its own transitions with [visible queries](state-management.md#catalog-observers) and the keyed write state. It passes one blocking decision to [OperationFeedback](blocking-operations.md#feature-owned-blocking). A global fetch count cannot tell which requests affect this screen.

All three tabs share [catalog field validation](../src/features/catalog/api/fields.ts), [snapshot handling](../src/features/catalog/hooks/useEditorSnapshot.ts), [the native editor shell and confirmation](../src/features/catalog/components/EditorFeedback.tsx), sticky notices, success feedback and one mutation gate. The workflow survives panel changes. Each request captures its [dependencies](state-management.md#resource-keys-and-dependencies) under the current verified generation. See [product and media outcomes](blocking-operations.md#product-and-media-outcomes) for the handoff between stages.

#### Administrative menu

[Menú](../src/features/catalog/components/MenuPanel.tsx) uses one authenticated, parameterless `GET /api/v1/admin/menu`. The [adapter](../src/features/catalog/api/menu.ts) requires HTTP 200 and a closed envelope with a positive safe `orderVersion`, complete category and product DTOs, unique canonical IDs within each resource and at most 1,500 combined entities. Reject disabled members, inconsistent category names or references, and out-of-order arrays. Categories and members within each group follow ascending `(sortOrder, id)`. Products follow their category sequence with unassigned items last.

[Group the snapshot](../src/features/catalog/menu.ts) before filtering. Every real category has a section, including empty categories. The final **Sin categoría** section exists only for unassigned members. Counts use all enabled products in each section, including manually unavailable and zero-stock items. The category's `productCount` also includes products outside the menu. Initially open empty sections and the first populated section. Preserve expansion by ID across refreshes and remove obsolete IDs.

[Menu filters](../src/features/catalog/hooks/useMenuView.ts) combine a literal case- and accent-insensitive name match, category and state. Apply the Products name rules with a 500 ms debounce and immediate clearing. Available and unavailable use the manual flag independently of stock. Out of stock requires enabled tracking and zero quantity. Hide groups without matches during name or state filtering unless a specific category was selected. Keep its empty or no-match message distinct.

Both product panels use the same [row controls](../src/features/catalog/components/ProductCells.tsx), ProductEditor, photo workflow and fresh protected detail. Creation from Menú enables membership and manual availability, requires a sale price and leaves tracking off. Only an explicitly selected, verified real category preselects an assignment. Otherwise start unassigned. The editor resource determines detail and save behavior. Moving or disabling a product may remove it from the current results while the editor reopens with fresh detail. Keep the originating tab selected.

See [menu ordering](blocking-operations.md#menu-ordering), [capacity feedback](blocking-operations.md#menu-capacity) and [menu visuals](design-system/README.md#menu-layout).

#### Products

The paired Todos frames (61:46534 and 61:48089) and their tables (61:46590 and 61:48145) establish the desktop layout. The [table](../src/features/catalog/components/ProductList.tsx) follows the V14 column order, with centered tracked amounts and text warnings. Keep images and purchase cost out of the list. Manual availability remains visible when stock is zero. A disabled menu shows no switch. Narrow screens wrap the toolbar, contain horizontal overflow in the named table and let the page scroll vertically.

[Product adapters](../src/features/catalog/api/products.ts) require 200 reads and closed envelopes. Check canonical IDs, timestamps, versions, pagination windows, active category and image pairs, inventory precision and derived status. Accept historical opaque keys only with the canonical public URL on the configured API origin. The detail and PATCH response must match the requested ID. The list uses the returned row version to change only manual availability after verifying the current query again. No per-row requests are needed.

The [editor](../src/features/catalog/components/ProductEditor.tsx) follows the 600 px product dialogs (65:53187 and 65:53333) with principal, menu and stock sections. Use [the canonical draft](../src/features/catalog/api/productWrites.ts) for input, blur and direct-submit validation. A name can repeat. A subtitle allows 150 single-line UTF-16 units. Blank optional values normalize to null. Only send changed writable fields, with the original expected version on edit. Trim before comparing and bound the serialized JSON to 8192 UTF-8 bytes. Never send an image URL, derived status or server metadata.

- Purchase and sale prices are nullable nonnegative safe integers in guaraníes. Zero is a price. An enabled menu always requires a sale price.
- Creation from Todos starts with menu and inventory independently unconfigured. First activation defaults to manual availability on, or zero units with no minimum. Disabling sends only the enable flag for that configuration. Retain stored values on reactivation.
- Parse whole units and pairs or up to three fractional digits for kg, g, l and ml. Accept a comma or dot, convert the digits to exact thousandths and check the maximum of 8,796,093,022,208 whole units before producing the JSON number. Changing an existing unit requires confirmation of the amount, explicit minimum or null, and any stored purchase price. Never convert implicitly.
- The server supplies stock status. In a valid draft, tracked zero takes precedence over a low warning at or below the minimum. Zero can hide an otherwise available menu product without changing manual availability.

#### Product images

[Image preparation](../src/features/catalog/images.ts) inspects static JPEG, PNG and WebP headers and animation markers before native decoding. The browser safety limits for originals are 20 MiB, 8192 pixels per side and 32 million pixels. Use the oriented bitmap once, preserve proportions and avoid upscaling. Re-encode on a canvas for a preview of the final bytes. Try WebP first, then JPEG for opaque pixels or PNG for transparency when WebP encoding is unavailable. Check the actual format. The soft targets are 1200–1600 pixels and roughly 100–300 KB. Small images may stay smaller. Bounded quality steps and smaller dimensions down to 680 pixels allow the hard ceiling to take priority. Verify the encoded result against the server limits of 2 MiB, 4096 pixels per side and 12 million pixels.

[MenuItem](../src/features/catalog/components/MenuItem.tsx) renders the same Design System Image in the grouped menu and ordering draft. It uses the current product association even for manually unavailable and out-of-stock products. The editor keeps ImageUploadField for the local file and persisted preview. Neither control fetches media.

[Private previews](../src/features/catalog/hooks/useImagePreview.ts) share a query between rows and the editor. They use the configured authenticated admin media GET with an unescaped validated key, never the public URL. Restrict keys to 1–1024 ASCII letters, digits, dots, underscores, hyphens and tildes, excluding the two dot segments. Require 200, supported MIME, bounded streamed bytes and successful decoding within the deadline. A preview error leaves the association intact. Only the editor offers a GET retry. See [preview ownership](state-management.md#private-image-previews) for admission and cleanup. Keep the picker presentational. Close bitmaps, release canvases and revoke replaced or unmounted blob URLs. Ignore late preparation after cancellation. Keep original files, optimized bytes and drafts out of persistent storage.

#### Category HTTP boundary

The [GET adapters](../src/features/catalog/api/categories.ts) take the configured client and an AbortSignal. Both endpoints specify 200 JSON. The callable client accepts any successful 2xx with a valid JSON document and matching decoder. Exact write statuses remain part of the keyed transport.

`decodeCategory` and `decodeCategories` validate the structure of closed envelopes, category rows and list pagination independently of the request. IDs are lowercase, text is trimmed, blank descriptions are null and counters are safe integers. Catalog shares the [ID and path rules](../src/shared/api/catalog.ts) with keyed preflight. Preserve Access's separate UUID rules. Compare UTC instants at D1 millisecond precision from 1970 through 9999. Version 1 requires equal timestamps and later versions permit equal or increasing instants. Extra fraction digits must be zero. The active assigned product count can change without advancing the category version.

Each adapter then checks that the decoded response matches its request. `getCategory` validates and lowercases the ID once for both the `/api/v1/admin/categories/{id}` path and the comparison with `data.id`. `listCategories` captures `categoryListParams(query)` once for the collection GET and requires the same `offset` and `limit` in the response. A mismatch returns `undefined` from the request-specific decoder, so the client rejects with an `ApiError` of kind `response`. Preserve server order and pagination, including a nonzero total on an empty page.

The [category queries](../src/features/catalog/queries/catalog.ts) capture the [normalized inputs](state-management.md#resource-keys-and-dependencies) once for both the Catalog key and its `privateQuery` function. Never read mutable form or filter values when the function runs or refetches.

The [category actions](../src/features/catalog/api/categoryWrites.ts) use [blocking operations](blocking-operations.md#transport-and-lifetime) for the following writes. Keep the draft and original version pinned through conflicts.

| Method          | Request                                                                                                                                            | Success               |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| POST collection | Required name and optional nullable description                                                                                                    | 201 category envelope |
| PATCH item      | Positive safe integer `expectedVersion` and at least one of name or description. Omission preserves a field. Blank or null clears the description. | 200 category envelope |
| DELETE item     | Positive safe integer `expectedVersion` in the query, no body                                                                                      | 204 empty             |

The form derives validity from the trimmed payload. Input, blur or a submission attempt reveals errors. A submit attempt focuses the first invalid field. Create requires valid fields. Save also requires a difference from the verified name or nullable description. Whitespace alone and reverting to the original values disable Save. Case and accent changes count. Apply the same checks to direct form submissions.

Catalog names, descriptions and searches reject unpaired UTF-16 surrogates. Preserve valid supplementary pairs and combining marks. Apply these checks before dispatch and to decoded read and write data. Names require a nonempty normalized key and 1–100 UTF-16 units without controls or line separators. Descriptions allow multiple lines and up to 1000 trimmed units. Both fields are sent on edit, including null to clear a description. Together the limits keep even JSON escapes under the 8192-byte ceiling. The server decides uniqueness and may return an unchanged version for a no-op. The PATCH decoder requires the requested ID. A mismatch is an uncertain outcome. See [category outcomes](blocking-operations.md#category-outcomes).

## Configuration and HTTP

Place API-dependent public routes and the protected session guard under one [configuration boundary](../src/app/providers/Configuration.tsx). Keep public pages that need no API outside it. The boundary fetches `/config.json` with both `mode` and `credentials` set to `"same-origin"`. This lets the browser send the Manager's Cloudflare Access cookie while rejecting cross-origin destinations. Redirects fail and HTTP caching is disabled. Keep every staging Manager path behind Access, including configuration and static assets. The JSON contains only public settings.

The static query validates the origin and creates one client per QueryClient, retained across route changes. Descendants consume the client through [useApiClient](../src/shared/api/context.ts), including beneath nested outlets. Failed setup offers a manual retry before any API call. See [local setup](../README.md#runtime-configuration). When hosting, serve the JSON separately from the SPA fallback and require revalidation or no-store.

The [Fetch client](../src/shared/api/client.ts) accepts root-relative `/api/` paths with simple name or ID segments. It checks the resolved origin, includes cookies, passes the query signal, disables caching and rejects redirects. The browser supplies Origin. GET and DELETE reject bodies. POST accepts an optional JSON object. PATCH and PUT require a JSON object. Only JSON bodies set Content-Type. These rules are enforced by TypeScript and at runtime. The auth feature calls POST `/api/auth/sign-in/email` with email and password, GET `/api/v1/admin/session` without a body and POST `/api/auth/sign-out` without a body. The browser manages the host-only Secure, HttpOnly, SameSite=Lax cookie.

Use `request(path, { method: "GET", signal, query: { page: 2, search, active: true, sort: ["name", "-id"] } }, decode)` for an endpoint that defines those fields. Pass a path without raw search strings, fragments or encoded segments. URLSearchParams encodes names and values, repeats arrays in order and omits undefined values. Only strings, booleans and finite numbers are supported. Keep sensitive fields out of URLs. The current five access endpoints take no query parameters.

Return a typed result from the feature decoder or undefined for invalid JSON shapes. Use `request(path, { method: "DELETE", signal }, "empty")` only when the contract allows an empty success, including 204. Unexpected bytes fail even on 2xx. JSON operations reject empty successes and incorrect content types. Wrap protected operations with the [auth helpers](state-management.md#private-queries-and-mutations). The shared transport has no application, router or auth dependency.

[Session validation](../src/features/auth/api/session.ts) checks separate closed envelopes around the same active profile and future UTC deadline. Only sign-in permits and requires `redirect: false`. Sign-out accepts exactly `{ success: true }`. Keep runtime checks local to preserve independent builds. The backend's inferred types are erased at runtime and do not check account activity or the client clock. Revisit generating a versioned client from OpenAPI if repeated changes across features justify a generation and compatibility pipeline. Avoid importing backend Zod or database packages into the SPA.

[Request deadlines](../src/shared/api/transport.ts) cover Fetch and JSON reads for configuration and API calls. The default is 15 seconds. Override `timeoutMs` only for a documented latency requirement. Caller cancellation aborts the request independently of its deadline. Neither path retries automatically.

Feature decoders narrow unknown successful JSON. Transport failures distinguish invalid requests, cancellation, timeouts, network errors, unexpected success documents and HTTP errors. HTTP errors retain status even without JSON, plus stable codes from application envelopes or native Better Auth responses, request ID (header first) and Retry-After when available. Only application errors can confirm session denial. Show caller-owned messages and keep server payloads out of logs. Check the [backend contract](../../orient-system-be/documents/API-Contract.md) and run `pnpm --silent openapi` in the backend package when changing DTOs.

### Keyed business writes

The [operations feature](../src/features/operations/index.ts) composes auth's private scope, the configured client's opt-in `prepareWrite` and the design system dialogs. [Keyed HTTP contracts](../src/shared/api/keyed.ts) restrict method, path, body, query and success status. The resource feature supplies the decoder and synchronous commit. See [blocking operations](blocking-operations.md) for the boundary between mutation completion, feature feedback and recovery. Ordinary Access calls and reads use the existing callable client.

## Hosting

The [staging runbook](../../orient-system-be/documents/staging.md) covers Wrangler, Workers Static Assets, private manifests, edge protection, security headers and rollback. A separate staging build excludes the Vite public directory and env files. The packager generates a public configuration and strict CSP from one validated HTTPS API origin. Serve each installation from its own Manager origin with SPA navigation fallback. Keep Storybook, development builds and secrets out of the upload. Provisioning and deployment remain manual.
