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
    ├── shared/
    ├── main.tsx
    ├── styles.css
    └── test-setup.ts
```

Keep development guidance in `documents/` and temporary feature context in `specifications/`. Neither directory supplies runtime assets. Keep tooling scoped to the Manager. Confirm tooling changes before introducing a root workspace or shared package.

### Source responsibilities

Create directories as needed. The [auth feature](../src/features/auth/index.ts) owns the lookup and sign-in contracts, their shared session decoder and the session query.

| Area                | Responsibility                                                            |
| ------------------- | ------------------------------------------------------------------------- |
| `app`               | Composition root, router, providers, application layouts and route guards |
| `features`          | Pages, feature UI, presentation logic, API operations and feature models  |
| `design-system`     | Semantic tokens, themes, reusable visual primitives and components        |
| `shared`            | Generic HTTP, configuration, utilities, generic hooks and types           |
| `assets` / `public` | Bundled or directly served static assets, respectively                    |

## Feature structure

```text
features/products/
├── api/
├── components/
├── hooks/
├── pages/
├── schemas/
├── types/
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

- `/` replaces the current history entry with `/dashboard`. The public `/login` placeholder and the not-found page work without configuration or an API. Unknown paths offer a dashboard link.
- Protected routes resolve configuration and [session state](state-management.md#authentication-boundaries) before mounting the shell. The backend authorizes every request. A confirmed denial replaces the protected entry with `/login`. History state carries only an expiration flag and an [allowlisted destination](../src/app/router/paths.ts). Validate it again before navigating after sign-in. Only `/dashboard` is currently supported, so discard search parameters and fragments and fall back to that path.
- The responsive shell owns the desktop collapse and narrow disclosure state. Desktop and mobile share [route, label and icon definitions](../src/app/layouts/ProtectedLayout.tsx) using the route constants. The app adapts SidebarItem with `useHref`, `useMatch` and `useLinkClickHandler`. Keep the single native anchor, keyboard focus and modifier clicks. [English shell and placeholder copy](../src/app/copy.ts) is temporary.

## Configuration and HTTP

Place API-dependent public routes and the protected session guard under one [configuration boundary](../src/app/providers/Configuration.tsx). Keep public pages that need no API outside it. The boundary loads same-origin `/config.json` without credentials, redirects or HTTP caching. Its static query validates the origin and creates one client per QueryClient, retained across route changes. Descendants consume the client through [useApiClient](../src/shared/api/context.ts), including beneath nested outlets. Failed setup offers a manual retry before any API call. See [local setup](../README.md#runtime-configuration). When hosting, serve the JSON separately from the SPA fallback and require revalidation or no-store.

The [Fetch client](../src/shared/api/client.ts) accepts root-relative `/api/` paths with simple name or ID segments. It checks the resolved origin, includes cookies, passes the query signal, disables caching and rejects redirects. The browser supplies Origin. The client supports GET, POST and PATCH with JSON headers only for JSON bodies. The guard calls GET `/api/v1/admin/session`. The auth feature also exposes `signIn` for POST `/api/auth/sign-in/email`. No form invokes it yet.

[Session validation](../src/features/auth/api/session.ts) checks separate closed envelopes around the same active profile and future UTC deadline. Only sign-in permits and requires `redirect: false`. Keep runtime checks local to preserve independent builds. The backend's inferred types are erased at runtime and do not check account activity or the client clock. Revisit generating a versioned client from OpenAPI if repeated changes across features justify a generation and compatibility pipeline. Avoid importing backend Zod or database packages into the SPA.

[Request deadlines](../src/shared/api/transport.ts) cover Fetch and JSON reads for configuration and API calls. The default is 15 seconds. Override `timeoutMs` only for a documented latency requirement. Caller cancellation aborts the request independently of its deadline. Neither path retries automatically.

Feature decoders narrow unknown successful JSON. Transport failures distinguish invalid requests, cancellation, timeouts, network errors, unexpected success documents and HTTP errors. HTTP errors retain status even without JSON, plus stable codes from application envelopes or native Better Auth responses, request ID (header first) and Retry-After when available. Only application errors can confirm session denial. Show caller-owned messages and keep server payloads out of logs. Check the [backend contract](../../orient-system-be/specifications/login/03-API.md) and run `pnpm --silent openapi` in the backend package when changing DTOs.

## Hosting

Cloudflare Workers Static Assets is the intended production host. Deployment, domain configuration, routing and security headers still require a separate deployment task.

- Serve the static Vite bundle from each restaurant's own Manager Worker and domain or subdomain. Configure SPA fallback for direct navigation and refreshes. Keep runtime code browser-compatible and independent of a persistent server or filesystem.
- Connect only to the installation's backend over HTTPS. Use the documented REST API and follow its cookie, credential and allowed-origin requirements. Configure the API base URL and other public settings per installation.
- Keep secrets, private installation manifests and production data out of the frontend bundle and Git. Isolate local, staging and production environments and protect remote administration.

Validate locally and in the [Manager workflow](testing.md#continuous-integration). Provisioning and deployment require an explicit request.
