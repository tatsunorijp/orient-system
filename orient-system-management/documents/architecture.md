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
└── src/
    ├── app/
    ├── design-system/
    ├── main.tsx
    ├── styles.css
    └── test-setup.ts
```

Keep development guidance in `documents/` and temporary feature context in `specifications/`. Neither directory supplies runtime assets. Keep tooling scoped to the Manager. Confirm tooling changes before introducing a root workspace or shared package.

### Source responsibilities

Create directories as needed. The scaffold contains `app` and `design-system`. Routing, feature modules and shared infrastructure are planned.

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

[ESLint](../eslint.config.js) blocks static imports and re-exports from app, features, API, backend, router and query modules inside the design system. This includes type-only imports and matching aliases. Review dynamic imports and transitive dependencies manually.

## Navigation and composition

When integrating application core, use React Router for public and protected layouts, nested routes, URL parameters and not-found handling. Resolve session status before showing protected content. Show a recoverable error on session lookup failure instead of treating all failures as logout. Preserve only safe, internal return URLs. The server authorizes every protected request. Route guards are a UX boundary only.

Compose QueryClient, theme and routing in the application root. Keep providers scoped to real shared concerns. Let content determine breakpoints for narrow, intermediate and wide layouts. Use CSS for layout and theming.

## Hosting

Cloudflare Workers Static Assets is the intended production host. Deployment, domain configuration, routing and security headers still require a separate deployment task.

- Serve the static Vite bundle from each restaurant's own Manager Worker and domain or subdomain. Configure SPA fallback for direct navigation and refreshes. Keep runtime code browser-compatible and independent of a persistent server or filesystem.
- Connect only to the installation's backend over HTTPS. Use the documented REST API and follow its cookie, credential and allowed-origin requirements. Configure the API base URL and other public settings per installation.
- Keep secrets, private installation manifests and production data out of the frontend bundle and Git. Isolate local, staging and production environments and protect remote administration.

Validate locally and in the [Manager workflow](testing.md#continuous-integration). Provisioning and deployment require an explicit request.
