# Routing and application composition

## Composition

Keep one QueryClient per running application instance, not one per render or route. Allow isolated clients and controlled runtime configuration in tests. Reuse `createThemeController` and `ThemeProvider` from the current design-system public entry point; preserve initialization before the application renders and the same CSS/semantic variables in Storybook. Compose router, configuration, query and theme providers at the app boundary. No global singleton containing user credentials or data from multiple installations. Keep app composition outside reusable UI.

Use React Router in its library SPA mode (browser history, no SSR or new server). Prefer a simple nested route tree and `Outlet` over a custom navigation system. Keep routing imports in `app` or appropriate feature pages; generic design-system components remain router-agnostic. Do not mix React Router loaders and TanStack Query caches for the same resource without a demonstrated need.

## Minimal route proposal

| Route | Layout and behavior |
| --- | --- |
| `/` | Replace-redirect to `/dashboard`. |
| `/login` | Public layout with a neutral placeholder; no form or credential handling. |
| `/dashboard` | Protected layout, minimal placeholder content; no metrics or business operations. |
| `*` | Accessible not-found page and safe internal navigation. |

The names and route paths are a Phase 3 proposal for review, not existing product features. Do not create empty pages for every future module. The protected shell renders only when a valid session query succeeds. It must not be previewable through an authentication bypass; use isolated test fixtures to verify it. For visual review without an active backend, use browser tests with mocked session responses or a test-only harness excluded from the production bundle. Do not make fake profiles, bypass switches or default authenticated modes part of the normal app.

## Layout and navigation

- Public layout: centered, responsive content container and semantic main landmark. Leave the actual login design to Phase 4.
- Protected layout: sidebar/navigation area, main content and page heading. Use a collapsible desktop sidebar and an accessible narrow-screen navigation treatment. Reuse the existing SidebarItem, Button/IconButton and semantic tokens; support keyboard operation, focus visibility and accessible labels. Keep collapse state local. Do not invent routes for unavailable functionality or add a nonfunctional logout button.
- Verify relevant Screens/Components Figma nodes if available. Use only approved visual patterns; no fabricated pixel fidelity. Keep layout styles responsive based on content, and leave detailed business screens for their features.
- Adapt navigation using React Router `Link`/`NavLink` or an equivalent composition seam, without importing router libraries into `src/design-system`. Preserve real anchor semantics, href, current state and collapsed accessible name; normal internal clicks must not reload the page. Preserve modifier clicks, browser back/forward and direct URL navigation. Do not use a router wrapper that nests anchors or buttons.
- Use localized/caller-owned labels and a small centralized source for new shell copy. Keep source identifiers and documentation English. Spanish is a proposed pilot UI locale; do not introduce a localization framework in this phase. Document what copy is temporary.

## Route guard and safe navigation

The guard is a UX boundary only, not authorization. Interpret the authoritative session query as described in `configuration-http-session.md`. Initial pending and recoverable errors never render protected content. A confirmed session 401 redirects with replace to the public placeholder and preserves an appropriate internal destination. A valid session renders the protected layout. A permission failure is not proof of logout. Show a retry action for transient failures. Avoid redirect loops; do not retry rejected credentials automatically.

Preserve only internal, known protected destinations for later post-login navigation (including legitimate query/hash if needed). Validate before navigating; reject external origins, protocol-relative paths, schemes, malformed/encoded escape attempts and login loops. Fall back to `/dashboard`. No tokens, credentials or private payloads in URL parameters. Phase 4 consumes this destination after successful authentication; this phase only establishes and tests the validation boundary.

Handle unexpected render errors with a small recoverable root/route error boundary, distinct from expected query or configuration errors. Provide accessible loading/error status and retry behavior without exposing raw exception details. Keep the real app free of Storybook-only imports, fixtures and test switches. Cloudflare SPA fallback configuration is deferred; validate direct route loads against the local Vite production preview.
