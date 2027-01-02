# Manager design system

Import reusable UI from [the public entry point](../../src/design-system/index.ts). Use [Storybook](../../README.md#verification) for examples and interactive review. The development catalog and Manager import [the same stylesheet](../../src/styles.css). Storybook 11.1 uses the React/Vite framework with explicit controls. Automatic prop extraction is disabled because the local file watcher failed with EMFILE.

## Changing a component

Verify the relevant [Figma components](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=1-2), both themes and the [paired examples](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=21-1559) before changing visuals. An authorized export can supply the same evidence. Record missing values or conflicting bindings and leave unverified styles unchanged.

Keep business rules, requests and routing in the caller. Prefer native controls, preserve keyboard and focus behavior and label interactive elements. Keep public exports deliberate. Update colocated stories and tests when changing a component. Review the [module boundaries](../architecture.md#dependencies) and [visual checks](../testing.md#reviewing-visual-changes).

## Tokens

- The local Button variables (11:3–11:8) and Button/Label style (11:9) are legacy references. Use the Orient semantic colors, layout and typography for buttons.
- [Tokens](../../src/design-system/tokens.css) map Primitives (13:2) to `--palette-*` and Orient · Layout (21:2) to `--space-*` and `--radius-*`. Values retain Figma pixel units. Text styles retain Inter weights, line heights and tracking. The bundled variable font comes from @fontsource-variable/inter under the SIL Open Font License.
- Colors · Light (13:3) and Colors · Dark (18:2) map camelCase roles to kebab-case variables. Follow aliases to their primitive, including dark aliases referencing light roles. Both modes use Teal600 for primary and White for onPrimary. Elevations map to `--shadow-low`, `--shadow-medium` and `--shadow-high`.
- Use semantic utilities such as `bg-surface text-text`, `text-body-small` and `border-control-border` or semantic CSS variables. Keep Tailwind v4 aliases in `@theme inline`. Check computed styles in both themes after changing a mapping.

## Themes

[Application startup](../../src/main.tsx) starts a controller before rendering and passes it to ThemeProvider. Call `useTheme()` for the resolved `theme`, `preference` and `setPreference`. Explicit light or dark preferences persist under `manager.theme`. System mode clears the key and follows the OS. Missing media queries fall back to light and unavailable storage leaves the preference in memory. The document root sets data-theme and color-scheme for native controls and portals. The [Storybook preview](../../.storybook/preview.tsx) uses the same controller.

Inherit the document theme through semantic variables. Keep theme resolution out of individual components. Verify OS changes, blocked storage and portal inheritance when changing the [controller](../../src/design-system/theme.ts).

## Component contracts

The IDs below refer to the [Components page](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=1-2) or the paired Screens frames for controls without masters. Supply localized copy, accessible action names and application callbacks from callers.

| API                      | Figma nodes               | Behavior                                                                                                                                                                                                                                                                               |
| ------------------------ | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Icon, Button, IconButton | 21:42, 21:502, 21:593     | 35 named Lucide glyphs with a 24 px default and 1.8 stroke, except the solid dots of GripVertical (69:73686). Icons inherit currentColor. Name icon-only buttons with aria-label. Buttons default to type button. The outlined danger variant uses error for its border and label.     |
| Avatar                   | 53:8393                   | Decorative initials from a name. Choose small, medium (default) or large. See [Avatar](#avatar).                                                                                                                                                                                       |
| SidebarItem, Tabs        | 21:717, 21:1242, 21:1321  | Links preserve current-page and collapsed names. Controlled tabs use unique IDs and automatic activation with arrows, Home and End. Navigation skips disabled items. An unavailable value displays the first enabled tab without firing onChange. Overflow scrolls inside the tablist. |
| TextField                | 21:889, 51:3856           | Pass `value` and `onChange` or `defaultValue`. The React 19 `ref` targets the native input. Error text replaces the hint and preserves external descriptions. See [password fields](#password-fields).                                                                                 |
| Checkbox, Switch         | 21:958, 21:1386           | Native inputs accept checked props. Set mixed on a checkbox for partial selection.                                                                                                                                                                                                     |
| [Select](select.md)      | 50:3627                   | A controlled, single-value combobox with a floating listbox.                                                                                                                                                                                                                           |
| MultiSelect              | 21:971, 21:1044, 21:1209  | Pass unique option values, selected values, onChange and removeLabel. Chips and options are internal. Tab reaches checkboxes, Space toggles and Escape returns to the trigger.                                                                                                         |
| Separator, Card, Toast   | 21:1395, 21:1492, 21:1543 | Cards compose optional icons, menu actions and content. Pass heading="h2" or "h3" for a section title. The default remains strong. Success uses status and error uses alert. The caller owns [placement and dismissal](#floating-success-toast).                                       |
| Modal, Alert             | 39:3424, 39:3401          | Native dialog in a body portal. Focuses Close and restores an available opener. Escape and Close call onClose. Backdrop clicks leave it open. Alert adds optional details and actions. Only the explicit action calls its callback. Callers control completion and closing.            |
| TextArea                 | 21:889                    | Native multiline field with a textarea ref. TextField also accepts numeric keyboard hints. See [fields](#text-and-image-fields).                                                                                                                                                       |
| [Image](#image)          | 69:81846 / 69:82543       | Fixed thumbnail with loading, ready, error and noImage states.                                                                                                                                                                                                                         |
| ImageUploadField         | 76:15443 / 76:15501       | Native file selection with a caller-owned preview. See [fields](#text-and-image-fields).                                                                                                                                                                                               |
| InlineAlert, EmptyState  | 61:44557, 75:13984        | Static messages with optional live announcements for InlineAlert. See [feedback](#inline-feedback-and-empty-content).                                                                                                                                                                  |
| ExpandableSection        | 69:81834 / 69:82531       | Controlled native button with a separate trailing slot. See [disclosure](#disclosure-and-tables).                                                                                                                                                                                      |
| Table                    | 61:49714 / 61:50407       | Named, scrollable native table with scoped column headers and caller-supplied rows. See [tables](#disclosure-and-tables).                                                                                                                                                              |
| Pagination               | 61:44501                  | Controlled one-based pages with independent page size selection. See [pagination](#pagination).                                                                                                                                                                                        |
| LoadingModal             | 69:83584                  | Caller-controlled blocking dialog. See [loading](#loading-modal).                                                                                                                                                                                                                      |

The current Alert places cancel and action on opposite sides without a decorative icon. The older confirmation symbol (34:6978) overlaps this contract. The Modal description calls for translucency while its main fill is opaque. The implementation uses the 30% text fill and 8 px background blur from [screen usage](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=34-8101). Dark mode inherits the active semantic colors. Separate dark dialog masters and dedicated pressed styles were unavailable.

For client-side navigation, pass a native anchor `onClick` handler to SidebarItem alongside `href`. Disabled items omit both. Keep [router integration](../architecture.md#navigation-and-composition) in the app.

### Avatar

The [Avatar](../../src/design-system/Avatar.tsx) uses the first grapheme of the first and last nonempty name parts, one for a single part and a question mark for blank input. Segment after uppercasing as well to contain expanding letters. Keep the initials hidden from assistive technology. Provide a name on the enclosing link when it is the only visible content. The component has no image, presence, theme or navigation state.

| Size   | Light / dark masters | Diameter | Padding  | Inter style          |
| ------ | -------------------- | -------- | -------- | -------------------- |
| Small  | 53:8381 / 53:8387    | 32 px    | Space/4  | Caption strong 21:34 |
| Medium | 53:8383 / 53:8389    | 40 px    | Space/6  | Label 21:31          |
| Large  | 53:8385 / 53:8391    | 64 px    | Space/12 | Heading 3 21:28      |

Use border-box sizing, Radius/999, centered initials, `selection` fill and `text` foreground in both themes. The [size story](../../src/design-system/Avatar.stories.tsx) inherits the catalog toolbar theme.

### Manager screen reference

The December 25 export uses login 34:7003 and account 34:8507 / 55:3967. The login column is 384 px wide with 32 px group spacing, a 40 px Store mark, Display heading, 20 px field gap and large primary action. Center the remaining groups after omitting recovery. The screen uses email-only copy and the current password TextField. Dark login inherits the shared theme.

Account sidebars 55:3726 / 55:4136 use a 248 px surface plus a 1 px divider, 16 px horizontal and 24 px vertical padding. The profile link uses a medium Avatar and the selected fill on the account route. The content begins 48 px from the divider and 32 px from the top. Use Heading 1, 20 px section gaps and outlined Cards up to 760 px wide with 20 px padding, 10 px gaps and Radius/16. The personal section uses a large Avatar. Preferences use Moon and a medium Switch with an external label. Actions 55:3961 / 55:4379 use the medium button with an error-colored outline and no icon. Both link directly to login.

The desktop landing uses the account shell and only the available destinations. Below the existing medium breakpoint use the mobile disclosure. Reduce main padding to 24 px and then 16 px on narrow screens, allow profile details to wrap and truncate only sidebar names. These responsive rules extend the desktop frames.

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

## Text and image fields

[Fields](../../src/design-system/Controls.stories.tsx) groups input variants. For numeric text, use `TextField` with `inputMode="numeric"` or `"decimal"` and a string value. The keyboard hint preserves empty strings, leading zeros and partial separators. Callers own parsing, validation, units and display formatting. Use `TextArea` for native multiline editing, vertical resizing and an HTMLTextAreaElement ref. Both support controlled or default values, native read-only and disabled props, a visible label, and external descriptions alongside the error or hint. The caller decides when to show errors. Catalog reveals them after input, blur or attempted submission and uses read-only fields without a form for inspection.

The December 28 local export uses Text field 21:889. Single line remains 44 px. Multiline masters 62:52918–62:52969 and 62:52978–62:53029 cover placeholder, focus, filled, error, disabled and read-only. Instances 61:50095 / 61:50788 stretch the 320 px example to 536 px. The control starts at 76 px with Radius/10, 10 px vertical and 12 px horizontal padding. Use Label, Body small and Caption with a 6 px gap. Light and dark use `control` (White / Slate900), `controlBorder` (Slate500 / Slate400), `focus` (Teal600 / Teal300) and `surfaceMuted` (Gray50 / Gray900).

[ImageUploadField](../../src/design-system/ImageUploadField.stories.tsx) accepts `label`, `selectLabel`, `removeLabel`, `onSelect(file)`, `onRemove`, optional `preview={{ src, alt }}`, `hasImage`, `accept`, `disabled`, `id`, `aria-describedby`, `error` and `hint`. The native input clears after selection so choosing the same file works. Cancel leaves the preview intact. A preview shows Remove automatically. Set `hasImage` to keep the same control when the image exists but the preview is unavailable. Remove returns focus to the picker. Disabled blocks both actions. The caller owns the file, checks its type and size, and manages the preview URL. The accept filter only guides the chooser.

The [Manager image policy](../../infrastructure/cloudflare/_headers) allows `img-src 'self' blob:`. Chromium blocks local object URLs with `'self'` alone. Create a URL for each newly selected file and keep it alive while the preview is in use, including after chooser cancellation. The example revokes the previous URL after React replaces or removes the preview and revokes any remaining URL on unmount. Remote media origins require separate review.

The image control follows paired screen elements 65:53200 / 65:53346 and 65:53202 / 65:53348. The muted 64 px thumbnail uses Radius/10, a 20 px Image glyph and a 12 px gap to the small outlined action. V14 supplies the optional remove affordance. The export has no dedicated upload master.

## Inline feedback and empty content

Use [Inline alerts and Empty states](../../src/design-system/Feedback.stories.tsx) for caller-supplied messages. Provide meaningful text even without color or icons. InlineAlert defaults to a static note. Set `role="status"` for a polite update or `role="alert"` for an urgent one. The icon is decorative. EmptyState takes `message`, optional `icon` and `orientation` (vertical by default). The master has no title or action slot.

- Inline alert 61:44557 uses a 16 px icon, an 8 px gap and centered Caption strong (12/18). Info 61:44515 / 61:44536 and Error 61:44522 / 61:44543 both bind to `error` (Red800 / Red300), with Info and CircleAlert respectively. Warning 61:44529 / 61:44550 uses the warning foreground roles above. Screen instances 76:15984 / 76:16150 confirm Warning. The export has no active Info instance.
- Empty state 75:13984 uses 16 px padding, an 8 px gap, a 24 px optional icon and Body small in `textMuted` (Teal700 / Slate200). Horizontal 75:13950 / 75:13968 starts at 56 px, also seen in 75:14731 / 75:14768. Vertical 75:13958 / 75:13976 starts at 104 px and has master evidence only. Both grow with wrapped text.

## Image

Import `Image` and `ImageProps` from the [public entry point](../../src/design-system/index.ts). The [States story](../../src/design-system/Image.stories.tsx) follows the theme toolbar. The caller supplies the state and owns all data access and object URLs.

| State | Props and rendering |
| --- | --- |
| `loading` | Optional `label`. The 20 px ring shares the LoadingModal spinner and stops for reduced motion. |
| `ready` | Required `src` and `alt`, optional `errorLabel`. Crop with object-fit cover. A browser image error shows ImageOff until the source or state changes. |
| `error` | Optional `label`. ImageOff indicates unavailable bytes. |
| `noImage` | Optional `label`. The standard Image glyph indicates no association. |

Use descriptive alt text for informative images and `alt=""` beside an equivalent product name. Supply a localized label when a placeholder conveys information. None of the states opens a live region. Keep the 40 × 40 px muted surface, Radius/8 and 20 px muted glyph across themes. The separate 64 px ImageUploadField keeps its picker and removal contract.

## Menu layout

The supplied December 28 Figma export pairs normal sections 69:81669 / 69:82366 and ordering frames 69:73924 / 69:77914. Use a 20 px panel inset, 16 px group gaps, 56 px muted disclosure headers, 44 px column headings and 64 px minimum product rows. The 40 px tiles at 69:81846 / 69:82543 and 69:74089 / 69:78079 use a 20 px Image glyph. Use [Image](#image) in both modes. The export and V14 prototype show a 10 px radius. The approved Manager refinement retains the existing 8 px radius.

Group the row under its product name. Keep localized price, stock and availability labels immediately before their values. At 740 px of container width and above, visually clip the labels while preserving them in the accessibility tree. Below that width show the same text. Hide the untracked dash from assistive technology and provide its meaning. Preserve quantity, unit and warning text. For repeated names, include the subtitle when present, category and original row number in switch, action and ordering names. Derive these from the full snapshot so filtering and local moves keep controls identifiable.

Keep the full count beside the disclosure and the named grip and move buttons outside it. Use the V14 stacked labels on narrow screens and let the page scroll vertically. Keep counts visible at 320 px. The ordering toolbar includes explicit local cancellation. Render the capacity Alert above its mounted editor with a single action and no cancel label. Use the existing native dialog and floating Toast focus rules.

## Disclosure and tables

[ExpandableSection](../../src/design-system/Navigation.stories.tsx) receives `label`, `expanded`, `onChange(next)`, optional `trailing` and children. The button keeps focus on activation. Its hidden panel stays mounted. Put counts and independent actions in the sibling trailing slot. Headers 69:81834 / 69:82531 use a 56 px muted surface, a 16 px chevron, Heading 3 and Caption. The header wraps at constrained widths. [Icons](../../src/design-system/Actions.stories.tsx) includes the existing Package and GripVertical. Masters 69:73668 / 69:73678 have six 3 px dots on a 24 px grid. Instances 69:74053 / 69:78043 scale to 20 px. Supply a named control for any action.

[Table](../../src/design-system/Table.stories.tsx) takes a localized `label`, `columns` with unique labels and optional header `align` (start, center or end), native row children and optional `emptyContent`. Supply `tr` elements with `td` or `th scope="row"`. Match body alignment with text-start, text-center or text-end. Cells accept ordinary content, including named actions. With no rows the empty slot spans the columns. A keyboard-focusable region contains horizontal overflow and preserves one table at all widths.

The disclosure and table use paired screens and V14 layout evidence. The export has no independent masters for these containers. List surfaces 61:49714 / 61:50407 use Radius/16, `surface` and `border` (Gray200 / Gray800). Headers 61:49738 / 61:50431 use muted Caption strong on `surfaceMuted` at 44 px. Rows 61:49744 / 61:50437 start at 72 px. V14 supplies 12 × 16 px cell padding and 20 px outer insets. At narrow widths the table retains horizontal scrolling inside the region. Catalog applies its vertical height limit only at 48 rem and above so the page scrolls vertically on phones.

## Pagination

[Pagination](../../src/design-system/Navigation.stories.tsx) takes integer `page` (one-based), nonnegative `totalItems`, positive `pageSize`, unique positive `pageSizes` including the current size, and `labels` for navigation, pageSize, previous, next and page(number). It clamps the displayed page to the available range. Empty results show page 1 with both arrows disabled. Only the first, last, current and immediately adjacent page numbers appear. `onPageChange` and `onPageSizeChange` report independent user choices.

Page numbers passed to `onPageChange` are also one-based. A request leaves the displayed page and `aria-current="page"` unchanged until the caller updates the props. The caller coordinates responses, corrects an out-of-range query page and decides when to reset after a size change. A display clamp never emits a callback.

Enter and Space keep focus on an enabled Previous or Next button for repeated navigation. After a controlled update, focus moves to the displayed current page only if the focused navigation button became disabled or disappeared. Choosing a size keeps focus on Select. If the user moves focus elsewhere, a later page, total or size update leaves it there.

Masters 61:44441 / 61:44471 and instances 61:49841 / 61:50534 establish a 76 × 44 px Select, Caption label, 32 px arrows and 36 px primary current page. Keep the trigger at 76 px. Pagination adds Space/20 to its popup width for a 96 px listbox before viewport clamping. Numeric options stay on one line with an unshrunk 18 px check. Other Select popups keep the trigger width. These take precedence over V14's shorter selector and tinted current page. V14 supplies the bounded window, ellipses, wrapping and navigation-only layout.

## Floating success Toast

Keep [Toast](../../src/design-system/Feedback.tsx) presentational. [CatalogToast](../../src/features/catalog/components/CatalogToast.tsx) owns the floating host, timer and dismiss behavior. Create, update and delete use the same bottom-right viewport position from 61:50338 and 61:51031.

- **Layer.** For create and edit, mount the host inside the active native dialog, outside the form. After `showModal()`, call `showPopover()` on a manual popover. This puts the Toast above the editor backdrop while keeping dismissal in the dialog's focus scope. A higher page `z-index` cannot cross the native top layer. After deletion the page hosts it. Without the Popover API the host remains a fixed element in its owner.
- **Geometry.** The [fixed host](../../src/features/catalog/pages/catalog.css) uses equal right and bottom gutters of 16 px below 40 rem and 24 px from 40 rem. Width is the smaller of 360 px and the viewport minus two gutters (288 px at 320 px). Keep it out of layout and independent of the dialog's size, clipping and scroll position. The editor, fields and actions stay in place.
- **Lifetime.** Wait until [blocking work](../blocking-operations.md#feature-owned-blocking) and confirmation are clear before first display. Count 4,500 ms of uncovered time. A later confirmation or loading dialog covers the existing Toast and pauses the timer. Resume the remainder without promoting, remounting or announcing it again. Dismissal, editor closure, another opening or admitted write, and owner retirement clear the old notification and timer.
- **Accessibility.** Use one atomic `role="status"` for success and a keyboard-reachable `Cerrar notificación` button. Keep focus where the workflow restored it. If the Toast owns focus when removed, return focus to the prior control when available. A newer modal owns input and Escape. Do not add a second live region or make the Toast another dialog.

## Loading modal

[LoadingModal](../../src/design-system/Modal.tsx) accepts only `open`, `title` and optional `description`. The native modal focuses its heading, exposes one status, blocks the background and ignores Escape and backdrop clicks. The spinner is decorative and stops moving with reduced motion. **The caller must guarantee closure**, including timeout and recovery. The component has no operation state, timer or retry policy. In [Feedback → Loading](../../src/design-system/Feedback.stories.tsx), use the external Storybook `open` control to finish.

### Focus and dismissal

Use a sibling Alert for confirmation. Modal and Alert initially focus Close. Escape or Close requests dismissal of the top dialog only. A [loading dialog](#loading-modal) above them keeps focus and ignores these dismissal attempts. The feature supplies [one continuous loading state](../blocking-operations.md#feature-owned-blocking) even when the underlying request changes.

Respect native restoration and any newer focus owner. If focus fell back to the body or stayed in a closing portal, the shared hook tries its connected, enabled opener, then the previous open dialog. A surviving Modal can focus its first button when the focused action disappeared as loading began. Catalog also repairs lost editor focus after replacing a form. Never move focus behind an active dialog.

When multiple dialogs close or an opener disappears, the caller owns a logical destination outside the portals. Restore the page trigger when usable, or a replacement such as search after deletion. See the [Strict Mode fixture](../../e2e/fixtures.tsx) for caller-managed focus after the commit.

### Native sizing

The loading card uses `width: 360px` and `max-width: calc(100% - var(--space-32))` to override the [native modal maximum](https://html.spec.whatwg.org/multipage/rendering.html). Chromium otherwise subtracts 6 px and `2em`, limiting the card to 282 px at a 320 px viewport and 16 px font size. The override leaves two Space/16 margins and a 288 px card. Long text wraps within it. The shared viewport height limit and internal scrolling keep the last line reachable while the document stays locked.

Masters 69:83564 / 69:83575 and screen instances 69:84245 / 69:86923 show a centered 360 px card, 32 px padding, Radius/24, a 1 px border and high elevation. A 40 px ring uses a 3 px `border` track and a round-ended quarter arc in `focus`. Space/16 separates the ring from the copy, with Space/8 between text frames. The 162 px reference height uses 18 and 14 px frames. Preserve the bound Heading 3 (18/26) and Body small (14/20) line heights when wrapping, trimming only the final line's excess space.

The exported backdrop binds to opaque Light text (Teal900) with an 8 px Figma background blur in both themes. The approved loading pattern and V14 specify Teal900 at alpha 0x50 and 4 px CSS blur. Loading uses that translucent treatment in both modes. The ordinary modal keeps its existing overlay.
