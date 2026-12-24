# Phase 2 addendum — Select (single selection)

Temporary implementation context; this supplements the existing Phase 2 documents, not a replacement for them. The owner approved `orient-select-preview.html` and requested that Select join the Design System and Storybook. Treat this approval as an additional Phase 2 requirement. The Figma library addition must be applied and checked by the owner before implementing final visual values. Do not modify Figma from Codex.

## Scope and source hierarchy

- Component family: `Orient/Select` in the Components page of [Orient System](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=1-2). Obtain the actual set/variant IDs after the local Figma plugin is applied. Do not guess them.
- Approved visual and interaction reference: [orient-select-preview.html](orient-select-preview.html). The preview is a review artifact, not production source. Use it to compare appearance and behavior; do not copy its hardcoded palette, sample data, global listeners or DOM scripting into React.
- Read the existing Phase 2 inventory, tokens/theme, component/Storybook and validation documents (03–05) where available. Inspect actual implementation first; continue from current state. Retain Phase 1 reconciliation and other Phase 2 work. If this is a follow-up on an already implemented Phase 2, limit changes to Select and relevant integration/tests/docs.
- Figma and the approved preview define visual intent. Existing verified semantic tokens and approved accessibility requirements take precedence over copied preview hex values. Report material discrepancies, missing bindings, or inaccessible Figma data; do not guess colors or mark parity verified without evidence. A verified local Figma export may substitute for MCP access. Do not introduce a competing theme or token system.

## Visual contract

Combine the existing Text field's label/control treatment with the Multi-select's dropdown treatment. This is a select-only control (not free text, not autocomplete, not Multi-select). Reference measurements: 44 px trigger height, 10 px trigger/popup radius, 12 px horizontal trigger padding, 6 px gap below the trigger, 10 px popup padding, 2 px option gap, 38 px minimum option height, 6 px row radius, 18 px icons, and medium elevation. The preview uses 320 px sample width; do not hardcode this as a production width. The control fills available width, allows a caller/container to constrain it and supports narrow layouts. Match the final Figma bindings and established spacing/type tokens; document approved fixed metrics when no corresponding token exists.

| State | Visual behavior |
| --- | --- |
| Placeholder | Empty value, muted placeholder and down chevron |
| Selected | One option label in normal text color; down chevron |
| Open | Focus border, up chevron, surface popup aligned below trigger, selected option uses semantic selection background/text and check icon |
| Disabled | Muted surface and border, no interaction |
| Error | Error border, trailing error icon plus chevron and associated supporting/error text |

Verify both themes and interactive hover, focus-visible, active option, long label, error+open and disabled states. Use the actual semantic palette: text, muted text, icon-muted, control, surface, border/edge, muted surface, focus, selection, link/selected text, error. Resolve icons from existing design assets when they match. Do not use theme-specific branches in the component to choose colors. The popup floats above content, does not push the surrounding form, is scrollable for long lists, and remains visible/usable at viewport edges and in Modal/Alert where relevant. Keep its stacking and theme scope consistent with existing overlays. The Figma open variant shows its menu inline only as a design specimen; it is not a runtime layout instruction.

## Component API proposal

Follow existing component conventions. A controlled public API is preferred; adapt names where the library already establishes a convention. Use a stable unique string value (not an array) with `null` for no selection, labels supplied by callers, and typed callbacks. No product-specific behavior or default options.

```ts
type SelectOption = { value: string; label: string; disabled?: boolean };
type SelectProps = {
  id?: string;
  name?: string;
  label: string;
  options: readonly SelectOption[];
  value: string | null;
  onValueChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  supportingText?: string;
  error?: string;
};
```

The API above is a proposed starting point, not a requirement to duplicate existing prop types. Expose useful accessibility attributes/ref where appropriate. Preserve label association (if visible label is hidden, retain an accessible name), required/invalid states and error description. If exposing `name`, implement and test form submission semantics, including disabled behavior; do not claim native required validation for a hidden input. Support clearing externally by setting the value to null; no clear button, search, chips or async options are required. Handle empty lists and disabled options without keyboard traps; empty-list copy must follow existing copy conventions or be caller-supplied. Keep selected value controlled, keep only open/active UI state local, and derive display label from options. Do not silently select the first item on opening, or fire change when browsing options. If selected value is no longer valid, follow the existing form conventions or render the empty display without silently mutating caller state; document it.

## Interaction and accessibility

Use a native select if it can faithfully implement the approved appearance and behavior; otherwise follow WAI-ARIA select-only combobox/listbox guidance, using a justified existing headless primitive if available. Do not add a ready-made visual library. Prefer shared field/popup utilities only where a real reusable abstraction exists; do not implement Select by passing `maxSelections=1` into Multi-select if semantics remain multi-select.

- Pointer: click trigger opens/closes, click enabled option commits exactly one value, closes and restores focus; outside click dismisses without committing. Selected row uses check, not checkbox. Disabled control cannot open; disabled options cannot be committed.
- Keyboard: open with Enter/Space or arrow keys, navigate options with arrows (skip disabled), Home/End and typeahead when appropriate. Enter/Space commits the active enabled option. Escape closes without changing selected value; Tab moves focus according to the documented pattern without trapping focus or accidentally selecting a value. Keep active and selected distinct and scroll active item into view. Document any justified variation from the approved preview or standard pattern. Correctly handle dismissal when focus leaves.
- If custom combobox: use appropriate `role=combobox`, `aria-expanded`, `aria-controls`, accessible name, `role=listbox`, option IDs and `aria-selected`; use `aria-activedescendant` if focus stays on the trigger. Never set `aria-multiselectable=true`. Ensure a real focus indicator in both themes. Handle repeated keys, empty list and multiple instances with unique IDs. Decorative icons are hidden from assistive tech. Use a `type=button` trigger to avoid accidental form submission.
- Ensure popup content is not clipped by containers; use existing overlay/positioning patterns rather than an ad hoc global event bus. Handle viewport changes and listener cleanup. Respect reduced motion if introducing animation. No business rules, API calls, routing, global store or theme-specific rendering branches.

## Files and Storybook

Follow established folder conventions, e.g. `src/design-system/components/Select/Select.tsx`, `Select.test.tsx`, `Select.stories.tsx`, `index.ts`, plus local styles/helpers only if justified. Update public exports and permanent component guidance. Add `Select` to the existing Storybook Design System category. Demonstrate Placeholder, Selected, Open, Disabled, Error and interactive controlled usage. Include long list, long labels/narrow width, keyboard/focus and empty/disabled options; reuse the Manager's theme toolbar/provider and global stylesheet. Do not create a second demo theme or application screen. Use fictional sample categories, with no production data.

## Acceptance

1. Verify the Figma set and theme/state mapping, record actual node references and any discrepancies. Confirm 10 variants, existing semantic token use, and icon consistency. Do not certify visual match from a screenshot alone.
2. Test pointer open, selecting one option, replacing prior selection, closing on outside click, Escape without commit, keyboard navigation and selection, focus restoration, disabled control/options, required/error labeling, external controlled value changes, empty list, long lists, unique IDs and absence of accidental submit. Use role/name queries, not arbitrary sleeps or internal state. Use browser tests/Storybook interactions for popup placement and theme switching when appropriate. Verify both light/dark semantic styles and contrast, responsive popup, Modal integration if implemented.
3. Run existing `pnpm check`, `pnpm build`, `pnpm build:storybook` (or actual documented script) and relevant existing E2E checks after building. Preserve existing validation-only Manager CI; no deployments. Report commands actually executed, failures and visual checks not performed.
4. Update lasting Design System documentation and story catalog, with source links and prop/usage guidance. Do not leave permanent documentation referencing this temporary addendum or the preview. No login, API, navigation, backend, deployment, Figma mutation, or unrelated refactoring.
