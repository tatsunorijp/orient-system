# Design system — Phase 2

This review covers the reusable React components, tokens, themes, Storybook catalog and the single-selection Select addition. The [design system guide](../../documents/design-system/README.md) describes the implemented API. The application scaffold remains independent of the catalog.

## Reference material

- The [Figma export audit](figma-audit.md) records variable IDs, alias chains, styles and component sets from the authorized export. Direct inspection was initially limited to page metadata. The export supplied the detailed inventory.
- The [Select requirements](select.md) and [interactive preview](orient-select-preview.html) cover the later addition. The snapshot predates that addition.
- Compare the relevant [Components](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=1-2) with [Screens](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=0-1) for usage. Record missing bindings, unverified variants and design conflicts. Keep the design file unchanged.

## Acceptance criteria

### Foundations and themes

- Resolve primitive and semantic aliases through each mode. Check color, alpha, units, spacing, radii, typography, elevation, icon glyphs and state treatments against source values. Identify fixed values and raw strokes explicitly. Screenshots alone cannot verify bindings.
- Verify computed Tailwind utilities and CSS variables in a browser. Compare the app, catalog and overlays with both light and dark settings. Test initial resolution, explicit preference, OS changes, blocked storage and missing media queries.
- Check responsive layouts, long text, keyboard focus and text, icon and control contrast. Report discrepancies such as the [known contrast issues](../../documents/design-system/README.md#known-contrast-issues).

### Components and catalog

| Component group                      | Review focus                                                                                             |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Icons, buttons, cards and separators | Glyphs, sizes, accessible names, disabled states, composition and spacing                                |
| Text fields, checkboxes and switches | Labels, hints, errors, read-only behavior, mixed and checked states, keyboard operation                  |
| Sidebar items and tabs               | Current link, collapsed names, active tab, scrolling and keyboard traversal                              |
| Select and MultiSelect               | Distinct single and multiple selection, disabled options, focus, dismissal and empty states              |
| Toast                                | Live announcements, dismissal and avoiding unexpected focus changes                                      |
| Modal and Alert                      | Focus containment and restoration, backdrop, blur, scrolling, explicit confirmation and optional actions |

Use interactive stories with fictional data and controls for meaningful props. Check that the static catalog shares the app's stylesheet and theme, and that the app bundle excludes Storybook. Exercise the [import restrictions](../../documents/architecture.md#dependencies) with representative relative, alias and type-only imports. Remove any deliberate violations after testing.

### Validation and scope

Follow the [verification commands](../../README.md#verification). Check the app smoke test and catalog interactions in Chromium. Record failed or skipped checks separately from visual comparisons. Preserve independent validation without publishing the catalog or deploying the Manager.

This scope excludes login, API integration, application routing, full business screens, global state libraries, backend changes and remote provisioning.

## Recorded local results

The original review reported a successful frozen install, `pnpm check`, app and catalog builds, and Storybook startup. The app and catalog browser tests used temporary local Chromium flags after macOS blocked Mach port registration. The catalog build reported a large chunk warning and local watcher limits affected live reload. These observations apply to that review only.
