# Manager architecture

## 1. Goals and stack

Build a responsive React SPA, feature by feature, with strict TypeScript, Vite, Tailwind CSS, React Router, TanStack Query and pnpm. Phase 1 tooling: Vitest, React Testing Library, Playwright, ESLint and Prettier. React Router and TanStack Query are planned for Phase 3 integration. React Hook Form, Zod, Storybook and Lucide (if compatible with Figma) are later-phase proposals, not required dependencies for the scaffold. The Manager owns its visual components; accessible headless primitives may be evaluated separately if they solve a concrete need.

Use a common Manager codebase with independent installations for each restaurant. No customer forks, tenant switching, cross-installation data or hardcoded Orient Food rules. The backend owns business rules and private data. Do not access D1, R2, Better Auth internals or backend implementation modules directly. See section 7 for the intended hosting architecture and deployment boundaries.

## 2. Organization

The following is the target layout for future phases, not a Phase 1 implementation checklist or a requirement to create empty folders.

```text
orient-system-management/
├── AGENTS.md
├── README.md
├── documentation/
├── package.json
├── pnpm-lock.yaml
├── public/
├── e2e/
└── src/
    ├── app/
    │   ├── router/
    │   ├── providers/
    │   └── layouts/
    ├── design-system/
    │   ├── AGENTS.md
    │   ├── tokens/
    │   ├── themes/
    │   ├── icons/
    │   └── components/
    ├── features/
    │   ├── auth/
    │   ├── dashboard/
    │   ├── products/
    │   ├── orders/
    │   ├── business-hours/
    │   └── settings/
    ├── shared/
    │   ├── api/
    │   ├── config/
    │   ├── hooks/
    │   ├── utils/
    │   └── types/
    ├── assets/
    └── main.tsx
```

Keep Manager tooling and dependencies scoped to the Manager. Preserve the existing backend workspace and lockfile. Confirm tooling changes before introducing a root workspace or shared package.

### Responsibilities

| Area                | Responsibility                                                            |
| ------------------- | ------------------------------------------------------------------------- |
| `app`               | Composition root, router, providers, application layouts and route guards |
| `features`          | Pages, feature UI, presentation logic, API operations and feature models  |
| `design-system`     | Semantic tokens, themes, reusable visual primitives and components        |
| `shared`            | Generic HTTP, configuration, utilities, generic hooks and types           |
| `assets` / `public` | Bundled or directly served static assets, respectively                    |

## 3. Feature structure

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

Create a folder only when it has a real responsibility. A small feature can start with a few files. Pages compose UI and bind feature hooks; visual components render props and emit events; hooks coordinate UI behavior and queries; API modules own endpoint-specific calls and DTO mapping. Introduce pure model functions when logic warrants it. Do not force a ViewModel class, repository interface or use-case layer for every feature.

Expose a deliberate public entry point for a feature. Avoid direct imports of another feature's internals. Cross-feature collaboration should be explicit; move shared code only if it is genuinely generic. No circular dependencies.

## 4. Dependencies

```text
app ────────────> features
 │                   │
 ├──> design-system <┤
 └──> shared <──────┘
         ^
         └── design-system (generic utilities only)
```

Shared code cannot depend on features, app or design-system. Design system cannot depend on app, business features or feature-specific API. Features never depend on app. The app composes features. Use public feature APIs when another feature genuinely needs them; do not use global barrels as a workaround for boundaries.

## 5. Planned navigation and composition (Phase 3+)

Use React Router for public and protected layouts, nested routes, URL parameters and not-found handling. Resolve session status before showing protected content. Show a recoverable error on session lookup failure instead of treating all failures as logout. Preserve only safe, internal return URLs. The server authorizes every protected request; route guards are a UX boundary only.

Compose QueryClient, theme and routing in the application root. Keep providers scoped to real shared concerns. Support narrow, intermediate and wide layouts based on content, not a device model. Use CSS for layout and theming.

## 6. Growth and delivery

Add capabilities in increments. Avoid premature global state, microfrontends, custom event buses, universal repositories and speculative shared packages. Keep API contracts stable. Validate the Manager build separately in CI using local build and test commands only. Deployment and remote installation verification are deferred until explicitly requested. Document new architectural decisions and their rationale.

## 7. Target hosting architecture (future deployment)

The following describes the intended production environment and architectural constraints. It is not an implementation or deployment task for Phase 1.

### Intended environment

- Host the Manager as a static React SPA using Cloudflare Workers Static Assets. No dedicated Manager server or server-side rendering is planned.
- Each restaurant will have an independent Manager Worker, domain or subdomain, backend Worker and dedicated data resources. Use the same Manager codebase across installations.
- Serve the Vite production build with client-side routing and SPA fallback so direct navigation and page refreshes on application routes work.
- The Manager will communicate with its own installation's backend through the documented REST API over HTTPS. Keep the API base URL and other public installation settings configurable rather than hardcoded. Authentication and authorization remain backend responsibilities.
- Follow the backend contract for cookie-based sessions, credentialed requests and allowed origins. Keep secrets, private installation manifests and production data out of the frontend bundle and Git. Protect remote administrative environments as required by the project-wide architecture.
- Keep local, staging and production environments isolated. The precise configuration, domains, routing, security headers and deployment process will be defined and verified in a later, explicitly approved deployment task.

### Phase 1 boundary

Build and test the application locally and in validation-only CI. Keep the code compatible with the intended static hosting model: use browser-compatible runtime APIs, produce a static Vite build, and avoid dependencies on a persistent server or filesystem at runtime.

Do not provision Cloudflare resources, configure Wrangler for deployment, change DNS, configure remote environments, add deployment workflows, run remote deployment commands or publish the Manager in Phase 1. Do not implement installation configuration or backend integration ahead of their approved phases. Deployment, staging and production verification will be requested separately once sufficient functionality is available. This section records the target architecture only; a successful local build does not constitute deployment readiness.
