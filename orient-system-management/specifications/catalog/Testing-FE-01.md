# FE-01 — Component verification

Use existing Vitest, React Testing Library, Storybook and Playwright. Use the existing Manager scripts, not new test frameworks. Test observable behavior rather than internal state. Use controlled story fixtures, no backend or live installation data. Keep stories limited to individual components and necessary supporting controls, no full-page compositions. Use isolated tests/harness for cross-dialog behavior. Do not add production routes for tests.

| ID    | Required evidence                                                                                                                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DS-01 | Inventory records existing components and missing variants; public exports are minimal; no unrelated dependency or token changes.                                                                                        |
| DS-02 | Relevant master/instance and both themes compared; semantic tokens, typography, focus, contrast, spacing and long labels verified with computed styles/browser where meaningful.                                         |
| DS-03 | Multiline label/ref, controlled/uncontrolled behavior as supported, hint/error precedence, disabled/read-only, external descriptions, resize/wrap; existing single-line/password regressions.                            |
| DS-04 | Numeric input preserves empty/partial text without silent coercion; correct native keyboard/inputMode, accessible label and errors.                                                                                      |
| DS-05 | Inline alert and Empty state orientation, optional content, meaningful role/name, long text wrap and dark contrast.                                                                                                      |
| DS-06 | Disclosure controlled state, Enter/Space, expanded/control linkage, focus, collapsed content not interactable, trailing actions independent of toggle.                                                                   |
| DS-07 | File selection/cancel/reselection/remove, disabled/error/help, preview replacement and unmount cleanup if URL is owned, no stale preview or network calls.                                                               |
| DS-08 | Pagination zero/one/many pages, current/first/last, disabled navigation, size choices, bounded number of visible buttons, callback values, keyboard, narrow wrapping.                                                    |
| DS-09 | Native table semantics, header association, right/center alignment as requested, empty and long rows, actions keyboard-accessible, contained scroll and no page overflow.                                                |
| DS-10 | New Grip icon consistent with existing family; existing Package reused. Icons not independently focusable; icon-only actions named.                                                                                      |
| DS-11 | Loading modal only when open, correct ring/copy/layout, reduced motion, no X/Escape/backdrop dismissal, real top-layer blocking pointer and keyboard, announcement and focus.                                            |
| DS-12 | Loading over editor/alert; close/unmount restores connected opener or appropriate active dialog; Strict Mode/repeated open-close; no scroll/focus or portal leak; existing ordinary Modal/Alert still dismiss as before. |
| DS-13 | Tabs skips disabled items and preserves active semantics; Select, Switch, Button, Toast, Avatar, login/account and existing e2e behavior unchanged.                                                                      |
| DS-14 | Real browser checks in both themes, wide/narrow and zoom-equivalent layout; compare current Figma evidence and V14 intent; log discrepancies separately.                                                                 |
| DS-15 | Final CI-equivalent gate complete; permanent docs and public exports updated; no active Catalog route, API calls, fake persistence or operations orchestrator.                                                           |

## Workflow

Use the Manager's pinned Node 26.13.0 and pnpm 10.34.10 (verify current manifest/.node-version). Reuse compatible dependencies, pnpm store and installed Playwright browser. Run targeted `pnpm test <actual-file-filter>` and `pnpm test:e2e --grep <test-name>` as useful; browser tests use current Manager/Storybook builds, so rebuild when source changes. No need to run root `./dev setup`, start D1 or recreate a backend DB for FE-01. Use Storybook's theme toolbar and actual story IDs. Use the existing Playwright configuration and local ports; no weakening browser flags, CSP, assertions or accessibility requirements to pass.

Final from `orient-system-management`:

```sh
pnpm check
pnpm build
pnpm build:storybook
# Only if the pinned Chromium shell is missing (Linux CI uses --with-deps):
pnpm exec playwright install --only-shell chromium
pnpm test:e2e
```

Install dependencies with `pnpm install --frozen-lockfile` only when setup/lockfile/toolchain requires it. `pnpm check` already includes the ordinary Vitest suite; avoid repeating it immediately with another full `pnpm test`. Do not invent coverage numbers: current Manager gate does not generate coverage by default. Report actual passing counts, skipped/failed tests, exact visual evidence (including gaps if Figma extraction unavailable), bundle results, and scope of browser checks. No production deployment. Before merge verify CI corresponds to the final PR commit. If the workflow only subscribes to opened, report that as a repository-policy discrepancy rather than silently editing CI in FE-01.
