# Manager design system

Import reusable UI from [the public entry point](../src/design-system/index.ts). Use [Storybook](../README.md) for examples and interactive review. The development catalog and Manager import [the same stylesheet](../src/styles.css). Storybook 11.1 uses the React/Vite framework with explicit controls. Automatic prop extraction is disabled because the local file watcher failed with EMFILE.

## Foundations

The authorized Orient-System.fig export contains [Components](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=1-2). Check the relevant set and the [paired examples](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=21-1559) when adding a variant. Record conflicting evidence before changing visuals.

- [Tokens](../src/design-system/tokens.css) map Primitives (13:2) to `--palette-*` and Orient · Layout (21:2) to `--space-*` and `--radius-*`. Values retain Figma pixel units. Text styles retain Inter weights, line heights and tracking. The bundled variable font comes from @fontsource-variable/inter under the SIL Open Font License.
- Colors · Light (13:3) and Colors · Dark (18:2) map camelCase roles to kebab-case variables. Follow aliases to their primitive, including dark aliases referencing light roles. Both modes use Teal600 for primary and White for onPrimary. Elevations map to `--shadow-low`, `--shadow-medium` and `--shadow-high`.
- Use semantic utilities such as `bg-surface text-text`, `text-body-small` and `border-control-border` or semantic CSS variables. Keep Tailwind v4 aliases in `@theme inline`. Check computed styles in both themes after changing a mapping.
- [Application startup](../src/main.tsx) starts a controller before rendering and passes it to ThemeProvider. Call `useTheme()` for the resolved `theme`, `preference` and `setPreference`. Explicit light or dark preferences persist under `manager.theme`. System mode clears the key and follows the OS. Missing media queries fall back to light and unavailable storage leaves the preference in memory. The document root sets data-theme and color-scheme for native controls and portals. Storybook runs the same controller inside its preview.

## Component contracts

The IDs below refer to the [main sets](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=21-393) and dialog section. Supply localized copy, accessible action names and application callbacks from callers.

| API                         | Figma nodes               | Behavior                                                                                                                                                                                                                                                                       |
| --------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Icon, Button, IconButton    | 21:42, 21:502, 21:593     | 32 named Lucide glyphs with a 24 px default and 1.8 stroke. Icons inherit currentColor. Name icon-only buttons with aria-label. Buttons default to type button.                                                                                                                |
| SidebarItem, Tabs           | 21:717, 21:1242, 21:1321  | Links preserve current-page and collapsed names. Controlled tabs use unique IDs and automatic activation with arrows, Home and End. Overflow scrolls inside the tablist.                                                                                                       |
| TextField, Checkbox, Switch | 21:889, 21:958, 21:1386   | Native inputs accept value or checked props. Error text replaces the hint. Set mixed on a checkbox for partial selection.                                                                                                                                                      |
| [Select](#select)           | 50:3627                   | A controlled, single-value combobox with a floating listbox.                                                                                                                                                                                                                   |
| MultiSelect                 | 21:971, 21:1044, 21:1209  | Pass unique option values, selected values, onChange and removeLabel. Chips and options are internal. Tab reaches checkboxes, Space toggles and Escape returns to the trigger.                                                                                                 |
| Separator, Card, Toast      | 21:1395, 21:1492, 21:1543 | Cards compose optional icons, menu actions and content. Success uses status and error uses alert. The caller owns placement and dismissal.                                                                                                                                     |
| Modal, Alert                | 39:3424, 39:3401          | A controlled native dialog in a body portal focuses Close and restores the opener. Escape and Close call onClose. Backdrop clicks leave it open. Alert adds optional details and actions. Only the explicit action calls its callback. Callers control completion and closing. |

The current Alert places cancel and action on opposite sides without a decorative icon. The older confirmation symbol (34:6978) overlaps this contract. The Modal description calls for translucency while its main fill is opaque. The implementation uses the 30% text fill and 8 px background blur from [screen usage](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=34-8101). Dark mode inherits the active semantic colors. Separate dark dialog masters and dedicated pressed styles were unavailable.

## Select

Use [Select](../src/design-system/Select.tsx) for a single choice. In [Storybook](../src/design-system/Select.stories.tsx), use **Interactive** for keyboard interaction and controls, **States** to compare field states, and **Layout** for constrained widths, long lists and Modal usage. Select the paintbrush in the preview toolbar to choose light, dark or system.

```tsx
const [value, setValue] = useState<string | null>(null);

<Select
  label="Category"
  placeholder="Choose a category"
  options={categories}
  value={value}
  onValueChange={setValue}
/>;
```

Supply a visible label and unique string values with caller-provided labels. Options may be disabled. A null or missing value displays the placeholder and leaves caller state intact. Empty and fully disabled lists disable the trigger. With `name`, a hidden input submits only a valid enabled selection while the control is enabled. The caller validates required fields. `required` marks the label and sets aria-required. An error overrides supporting text. A ref targets the trigger.

Enter, Space and arrows open the list. Arrows wrap across enabled items. Home, End and typed prefixes move the active option. Enter or Space commits a change, and clicking a row returns focus to the trigger. Escape, blur and outside clicks dismiss. Tab dismisses and continues through the form. Focus stays on the combobox during keyboard navigation. The native popover floats above clipping containers and flips upward when space is limited.

The [Orient/Select set](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3627) uses 44 px triggers, 38 px minimum rows and 18 px icons. The preview caps scrolling at 226 px. The 320 px frame is a sample width. Placeholder and Selected have unbound Figma strokes in both themes. Their values match `--control-border`. The open state uses focus, selection, link and the medium elevation.

| State       | Light                                                                                        | Dark                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Placeholder | [50:3517](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3517) | [50:3572](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3572) |
| Selected    | [50:3525](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3525) | [50:3580](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3580) |
| Open        | [50:3533](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3533) | [50:3588](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3588) |
| Disabled    | [50:3552](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3552) | [50:3607](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3607) |
| Error       | [50:3560](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3560) | [50:3615](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3615) |

## Review

Light warning on surface measures 1.74:1. Pair it with readable text and review a darker warning role before relying on a standalone indicator. Dark switch thumb against the inactive track measures 2.68:1. Review a darker inactive track or contrasting thumb edge in Figma. Current values follow the source.

Keep stories and tests beside the implementation. Review narrow and wide layouts, keyboard traversal, contrast, focus and portal inheritance. See [testing](testing.md). ESLint rejects static imports and re-exports, including type-only and alias paths, from app, features, API, backend, router and query modules inside the design system. Dynamic imports and transitive dependencies require review.
