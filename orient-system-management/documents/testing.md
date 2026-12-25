# Testing and verification

Use the [Manager README](../README.md#verification) for commands, browser installation and the build order.

## Choosing coverage

| Scope                            | Tool and location                                                                                                           | What to verify                                                                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pure logic                       | Vitest, `.test.ts` beside the source                                                                                        | State transitions, edge cases and error handling                                                                                                                  |
| React components                 | Vitest and React Testing Library, `.test.tsx` beside the component                                                          | Observable behavior through accessible names, roles, input, focus and callbacks                                                                                   |
| Session contracts and operations | [Decoder tests](../src/features/auth/api/session.test.ts) and [query tests](../src/features/auth/hooks/useSession.test.tsx) | Exact envelopes, active users, dates, single-flight operations, canceled work, late responses and ambiguous outcomes                                              |
| Session boundary                 | [Vitest and React Testing Library](../src/app/App.test.tsx)                                                                 | Login validation, cooldown, safe returns, Strict Mode handoff, all roles, logout reconciliation, deadline and cache isolation                                     |
| Application                      | [Playwright scenarios](../e2e/manager.spec.ts)                                                                              | Built routes, history, configuration, keyboard login, sidebar and mobile profile, theme persistence, logout, long names and zoom-equivalent reflow in both themes |
| Component catalog                | [Design system](../e2e/design-system.spec.ts) and [Select](../e2e/select.spec.ts) browser tests                             | Computed styles, keyboard interaction, popup placement, dialogs, focus and narrow layouts in both themes                                                          |

Vitest collects tests under `src/` using jsdom, Testing Library matchers and automatic cleanup. Restore any storage, media queries and document state your test changes. Use a real browser for layout, computed CSS, native dialogs and popovers.

Use a fresh QueryClient for each app test. Intercept configuration and session requests with fictional data. Keep authenticated fixtures in tests and exercise the real route guard. These tests cover Manager behavior independently of real HTTPS cookies, CORS enforcement by the server or a deployed SPA fallback. Use controlled clocks where needed and isolated local resources. Avoid arbitrary sleeps and assertions tied to implementation details. Never test mutations against production.

## Local HTTPS smoke test

Use [the local launcher](../../README.md#daily-use) in an isolated checkout with a fictional demo account. Use two independent browser profiles with the temporary localhost certificate trusted only for those profiles. Keep credentials and cookies out of recordings and logs.

1. Open login in each profile. Verify that the credentialed session lookup returns a denial and that the form is usable.
2. Sign in through the form in each profile. Check for a single sign-in POST, a Secure HttpOnly SameSite=Lax cookie and no extra GET on first entry or when opening the account from the sidebar.
3. Toggle the theme, reload the account and check both restoration and preference persistence. Direct login with a valid cookie should return to the protected area.
4. Open a second tab in the first profile. Sign out in one tab and verify both tabs hide private content. Sign in again from one tab and verify the other restores through the API.
5. Sign out in one profile. Check cookie removal, Back and refresh with no private view. Refresh the second profile and verify it still has access. Sign it out separately.

## Reviewing visual changes

The [catalog Vite config](../.storybook/vite.config.ts) shares the UI plugins and excludes the Manager public directory, including installation settings. Keep stories beside components. Use the [design system guide](design-system/README.md) to compare affected states with Figma in light and dark modes. Check keyboard traversal, visible focus, contrast, long content and responsive layouts. Record gaps in source evidence or browser coverage separately from passing automated checks.

## Continuous integration

The [Manager workflow](../../.github/workflows/manager.yml) runs on changes to this package or its workflow. It installs from the frozen lockfile, runs `pnpm check`, builds the application and Storybook and tests both builds in Chromium. It uses read-only repository permissions, runs independently of backend validation and has no deployment step.

The Manager suite uses intercepted API responses, including the two-page BroadcastChannel test. Both theme flows also apply the staging CSP from the Manager header template. Component tests cover delayed results, concurrent denials, competing writers, role changes, fallback and cleanup. Run `pnpm test:e2e --grep "two Manager pages"` after both builds to isolate the cross-tab case. The [staging validation workflow](../../.github/workflows/staging.yml) checks the actual Static Assets responses locally. The [real full-stack suite](../../specifications/peding-automated-integration-tests.md) remains deferred.
