# Testing and verification

Use the [Manager README](../README.md#verification) for commands, browser installation and the build order.

## Choosing coverage

| Scope             | Tool and location                                                                               | What to verify                                                                                           |
| ----------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Pure logic        | Vitest, `.test.ts` beside the source                                                            | State transitions, edge cases and error handling                                                         |
| React components  | Vitest and React Testing Library, `.test.tsx` beside the component                              | Observable behavior through accessible names, roles, input, focus and callbacks                          |
| Application       | [Playwright smoke test](../e2e/manager.spec.ts)                                                 | The production build loads with its page title, heading and computed Tailwind layout                     |
| Component catalog | [Design system](../e2e/design-system.spec.ts) and [Select](../e2e/select.spec.ts) browser tests | Computed styles, keyboard interaction, popup placement, dialogs, focus and narrow layouts in both themes |

Vitest collects tests under `src/` using jsdom, Testing Library matchers and automatic cleanup. Restore any storage, media queries and document state your test changes. Use a real browser for layout, computed CSS, native dialogs and popovers.

Use fictional fixtures, controlled clocks where needed and isolated local resources. Avoid arbitrary sleeps and assertions tied to implementation details. Never test mutations against production.

## Reviewing visual changes

Keep stories beside components. Use the [design system guide](design-system/README.md) to compare affected states with Figma in light and dark modes. Check keyboard traversal, visible focus, contrast, long content and responsive layouts. Record gaps in source evidence or browser coverage separately from passing automated checks.

## Continuous integration

The [Manager workflow](../../.github/workflows/manager.yml) runs on changes to this package or its workflow. It installs from the frozen lockfile, runs `pnpm check`, builds the application and Storybook and tests both builds in Chromium. It uses read-only repository permissions, runs independently of backend validation and has no deployment step.
