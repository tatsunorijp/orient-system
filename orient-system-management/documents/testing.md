# Testing and verification

Use the [Manager README](../README.md#verification) for commands, browser installation and the build order.

## Choosing coverage

| Scope                        | Tool and location                                                                                                           | What to verify                                                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Pure logic                   | Vitest, `.test.ts` beside the source                                                                                        | State transitions, edge cases and error handling                                                                                        |
| React components             | Vitest and React Testing Library, `.test.tsx` beside the component                                                          | Observable behavior through accessible names, roles, input, focus and callbacks                                                         |
| Session decoders and sign-in | [Decoder tests](../src/features/auth/api/session.test.ts) and [query tests](../src/features/auth/hooks/useSession.test.tsx) | Both envelopes, active users, dates, first entry, restoration, cancellation and malformed responses                                     |
| Session boundary             | [Vitest and React Testing Library](../src/app/App.test.tsx)                                                                 | Cached access, denials, retry, cancellation, deadline, identity changes and late responses                                              |
| Application                  | [Playwright scenarios](../e2e/manager.spec.ts)                                                                              | Production routes, history, refresh, configuration, session outcomes, computed layout and responsive keyboard navigation in both themes |
| Component catalog            | [Design system](../e2e/design-system.spec.ts) and [Select](../e2e/select.spec.ts) browser tests                             | Computed styles, keyboard interaction, popup placement, dialogs, focus and narrow layouts in both themes                                |

Vitest collects tests under `src/` using jsdom, Testing Library matchers and automatic cleanup. Restore any storage, media queries and document state your test changes. Use a real browser for layout, computed CSS, native dialogs and popovers.

Use a fresh QueryClient for each app test. Intercept configuration and session requests with fictional data. Keep authenticated fixtures in tests and exercise the real route guard. These tests cover Manager behavior independently of real HTTPS cookies, CORS enforcement by the server or a deployed SPA fallback. Use controlled clocks where needed and isolated local resources. Avoid arbitrary sleeps and assertions tied to implementation details. Never test mutations against production.

## Reviewing visual changes

The [catalog Vite config](../.storybook/vite.config.ts) shares the UI plugins and excludes the Manager public directory, including installation settings. Keep stories beside components. Use the [design system guide](design-system/README.md) to compare affected states with Figma in light and dark modes. Check keyboard traversal, visible focus, contrast, long content and responsive layouts. Record gaps in source evidence or browser coverage separately from passing automated checks.

## Continuous integration

The [Manager workflow](../../.github/workflows/manager.yml) runs on changes to this package or its workflow. It installs from the frozen lockfile, runs `pnpm check`, builds the application and Storybook and tests both builds in Chromium. It uses read-only repository permissions, runs independently of backend validation and has no deployment step.
