# Application Core — implementation plan

## Scope and sequence

| Step | Deliverable |
| --- | --- |
| 1. Baseline | Inspect current files, instructions, CI and generated OpenAPI. Verify previous password and contrast fixes; avoid reimplementing them. Run existing checks before changes when practical. |
| 2. Dependencies and configuration | Install compatible pinned React Router and TanStack Query in the Manager only. Implement validated public runtime configuration. |
| 3. Transport | Implement a small Fetch-based client, response decoding, normalized failures and cancellation. |
| 4. Composition | Compose theme, configuration, query client, router and error/loading boundaries. |
| 5. Routing and shell | Public/protected layouts, minimal responsive shell, navigation adapter and not-found page. |
| 6. Session boundary | Read-only session query, explicit session states, protected route guard and safe return destination. Test without actual credentials. |
| 7. Handoff | Add focused tests and browser scenarios, verify independent CI, update durable guides and report limitations. |

Steps 4–6 may be implemented together to keep composition coherent. Finish a usable increment rather than introducing empty layers.

## Proposed structure

```text
src/
├── app/
│   ├── App.tsx
│   ├── providers/
│   ├── router/
│   └── layouts/
├── design-system/         # Existing public API, tokens and components
├── features/
│   └── auth/              # Session contract and read-only query only
│       ├── api/
│       ├── hooks/
│       └── index.ts
├── shared/
│   ├── api/
│   └── config/
├── main.tsx
└── styles.css
```

Names are a target, not a mandatory file count. Colocate tests with implementations. Create only used folders. `app` owns routing, providers and layouts; `features/auth` owns access-specific DTOs, query keys and session interpretation; `shared/api` owns transport and generic failures; `shared/config` owns runtime configuration. Reuse the existing design system and theme controller. Do not place a router or a query client inside the design system. Do not import backend implementation files into browser code. Do not introduce an all-purpose repository, service locator, event bus or application-wide global store.

Use the existing strict TS, Vite, Tailwind v4, Lucide, Storybook, Vitest, React Testing Library, Playwright, ESLint, Prettier and pnpm. Install only the chosen React Router library and `@tanstack/react-query` for runtime additions; check compatibility with the actual React/Vite/Node/pnpm versions and commit the Manager lockfile. Prefer native Fetch; no Axios, Redux, Zustand, new design library or form/validation library merely to anticipate Phase 4. Use narrow runtime decoders for the current API boundary; evaluate schema generation or validation dependencies when actual needs justify them.

## Follow-up from Phase 2

The SidebarItem/router adapter is in scope because it is needed by the shell. Extend the existing component only if necessary, with a small explicit composition API, preserving accessibility and current styles. Extend lint rules to enforce new module boundaries, including static type imports/re-exports; verify representative prohibited imports. Do not enforce speculative rules that obstruct valid dependency direction. Keep the previously identified Select refactor, MultiSelect disable/re-enable fix, CSS splitting and general public prop exports as separate follow-ups unless directly blocking this increment. Preserve Storybook's component-only catalog. No broad design-system redesign.

## Not in scope

- Phase 4: login form, submitting credentials, sign-out, profile edits, password recovery UI, end-to-end real authentication and cookie lifecycle validation.
- Products, categories, orders, hours, dashboard metrics, user management, permissions editor, feature flags, payment, AI, WhatsApp integration.
- Cloudflare resources, DNS, Wrangler deployment config, deployment or remote validation. No backend changes. Do not weaken authentication or CORS to simplify local development.
- New Figma components or edits. Visual shell details require verified Figma references; use a neutral structural layout where evidence is unavailable and disclose that limitation.

The goal is an application core ready for the next feature, not production readiness.
