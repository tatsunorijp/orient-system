# Manager design system

Import reusable UI from [the public entry point](../../src/design-system/index.ts). Use [Storybook](../../README.md#verification) for examples and interactive review. The development catalog and Manager import [the same stylesheet](../../src/styles.css). Storybook 11.1 uses the React/Vite framework with explicit controls. Automatic prop extraction is disabled because the local file watcher failed with EMFILE.

## Changing a component

Verify the relevant [Figma components](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=1-2), both themes and the [paired examples](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=21-1559) before changing visuals. An authorized export can supply the same evidence. Record missing values or conflicting bindings and leave unverified styles unchanged.

Keep business rules, requests and routing in the caller. Prefer native controls, preserve keyboard and focus behavior and label interactive elements. Keep public exports deliberate. Update colocated stories and tests when changing a component. Review the [module boundaries](../architecture.md#dependencies) and [visual checks](../testing.md#reviewing-visual-changes).

## Tokens

- [Tokens](../../src/design-system/tokens.css) map Primitives (13:2) to `--palette-*` and Orient · Layout (21:2) to `--space-*` and `--radius-*`. Values retain Figma pixel units. Text styles retain Inter weights, line heights and tracking. The bundled variable font comes from @fontsource-variable/inter under the SIL Open Font License.
- Colors · Light (13:3) and Colors · Dark (18:2) map camelCase roles to kebab-case variables. Follow aliases to their primitive, including dark aliases referencing light roles. Both modes use Teal600 for primary and White for onPrimary. Elevations map to `--shadow-low`, `--shadow-medium` and `--shadow-high`.
- Use semantic utilities such as `bg-surface text-text`, `text-body-small` and `border-control-border` or semantic CSS variables. Keep Tailwind v4 aliases in `@theme inline`. Check computed styles in both themes after changing a mapping.

## Themes

[Application startup](../../src/main.tsx) starts a controller before rendering and passes it to ThemeProvider. Call `useTheme()` for the resolved `theme`, `preference` and `setPreference`. Explicit light or dark preferences persist under `manager.theme`. System mode clears the key and follows the OS. Missing media queries fall back to light and unavailable storage leaves the preference in memory. The document root sets data-theme and color-scheme for native controls and portals. The [Storybook preview](../../.storybook/preview.tsx) uses the same controller.

Inherit the document theme through semantic variables. Keep theme resolution out of individual components. Verify OS changes, blocked storage and portal inheritance when changing the [controller](../../src/design-system/theme.ts).

## Component contracts

The IDs below refer to the [Components page](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=1-2). Supply localized copy, accessible action names and application callbacks from callers.

| API                      | Figma nodes               | Behavior                                                                                                                                                                                                                                                                       |
| ------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Icon, Button, IconButton | 21:42, 21:502, 21:593     | 33 named Lucide glyphs with a 24 px default and 1.8 stroke. Icons inherit currentColor. Name icon-only buttons with aria-label. Buttons default to type button.                                                                                                                |
| SidebarItem, Tabs        | 21:717, 21:1242, 21:1321  | Links preserve current-page and collapsed names. Controlled tabs use unique IDs and automatic activation with arrows, Home and End. Overflow scrolls inside the tablist.                                                                                                       |
| TextField                | 21:889, 51:3856           | Pass `value` and `onChange` or `defaultValue`. The React 19 `ref` targets the native input. Error text replaces the hint and preserves external descriptions. See [password fields](#password-fields).                                                                         |
| Checkbox, Switch         | 21:958, 21:1386           | Native inputs accept checked props. Set mixed on a checkbox for partial selection.                                                                                                                                                                                             |
| [Select](select.md)      | 50:3627                   | A controlled, single-value combobox with a floating listbox.                                                                                                                                                                                                                   |
| MultiSelect              | 21:971, 21:1044, 21:1209  | Pass unique option values, selected values, onChange and removeLabel. Chips and options are internal. Tab reaches checkboxes, Space toggles and Escape returns to the trigger.                                                                                                 |
| Separator, Card, Toast   | 21:1395, 21:1492, 21:1543 | Cards compose optional icons, menu actions and content. Success uses status and error uses alert. The caller owns placement and dismissal.                                                                                                                                     |
| Modal, Alert             | 39:3424, 39:3401          | A controlled native dialog in a body portal focuses Close and restores the opener. Escape and Close call onClose. Backdrop clicks leave it open. Alert adds optional details and actions. Only the explicit action calls its callback. Callers control completion and closing. |

The current Alert places cancel and action on opposite sides without a decorative icon. The older confirmation symbol (34:6978) overlaps this contract. The Modal description calls for translucency while its main fill is opaque. The implementation uses the 30% text fill and 8 px background blur from [screen usage](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=34-8101). Dark mode inherits the active semantic colors. Separate dark dialog masters and dedicated pressed styles were unavailable.

For client-side navigation, pass a native anchor `onClick` handler to SidebarItem alongside `href`. Disabled items omit both. Keep [router integration](../architecture.md#navigation-and-composition) in the app.

### Password fields

Use `TextField type="password"` with localized `showPasswordLabel` and `hidePasswordLabel`. The caller chooses `autoComplete`. The field starts masked and stores only visibility. Eye and EyeOff use `iconMuted` in a 24 px slot with a full-height hit area. The error icon sits before the action with an 8 px gap.

Clicking the action preserves input focus. Tab reaches the button, where Space or Enter changes visibility without submitting. Enter in the input retains native form behavior. Read-only values can be revealed. Disabling the field masks it and disables the action. See [Controls → Inputs → Fields](../../src/design-system/Controls.stories.tsx) for all TextField variants.

## Warning and Switch contrast

| Semantic role                      | Light     | Dark      |
| ---------------------------------- | --------- | --------- |
| `--warning-text`, `--warning-icon` | Yellow700 | Yellow300 |
| `--warning-background`             | Yellow400 | Yellow300 |
| `--on-warning`                     | Teal900   | Teal900   |
| `--switch-track` (off)             | Slate500  | Slate500  |
| `--switch-thumb`                   | White     | White     |

Use `text-warning-text` and `text-warning-icon` on ordinary surfaces. The compatibility alias `--warning` resolves to `--warning-text`. Light foreground contrast is 5.24:1 on White and 4.95:1 on Cream50. Pair `bg-warning-background` with `text-on-warning` and a readable message or icon. This pairing exceeds 7:1 in both themes. Bright yellow alone is insufficient on White.

All four Dark Off Switch masters bind to `switchTrack`. The white thumb measures 3.95:1 against the off track, which measures 4.00:1 on Dark surface and 3.37:1 on Dark muted surface. The checked track retains `primary`. Its edge measures only 2.61:1 on Dark muted surface, so preserve the contrasting thumb and its position as state cues.

**Figma annotations pending correction.** The `warning` descriptions still call it a fill. Captions 19:98 and 23:3563 still say Yellow400 for Light warning, and 23:3545 says Slate400 for Dark switchTrack. The table follows the bound variables and active masters.
