# Select — Phase 2 addition

Add a controlled single-choice field alongside MultiSelect. Keep the multiple-selection contract unchanged. Use the [approved interactive preview](orient-select-preview.html) for comparison and the [implemented Select guide](../../documents/design-system/select.md) for the public API, Storybook examples and Figma node references.

## Visual scope

Compare the five states in both themes with [Orient/Select](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3627). Verify the actual bindings through Figma or an authorized export. Keep the preview's palette, example data and DOM scripts out of the application.

| State       | Expected appearance                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------ |
| Placeholder | Muted placeholder and down chevron                                                               |
| Selected    | One label in the normal text color and down chevron                                              |
| Open        | Focus border, up chevron, elevated surface, selected row with a check and distinct active option |
| Disabled    | Muted surface and border, no interaction                                                         |
| Error       | Error border, error icon, chevron and associated error message                                   |

Reference measurements include a 44 px trigger, 10 px trigger and popup radii, 12 px horizontal trigger padding, 6 px popup gap, 10 px popup padding, 2 px row gap, 38 px minimum row height, 6 px row radius, 18 px icons and medium elevation. The 320 px example must adapt to the available width. Check hover, focus, error while open, long labels and narrow containers.

## Acceptance scenarios

- Supply unique string values, caller-provided labels and a controlled value. Opening and browsing must preserve the selection. Commit a single enabled choice by keyboard or pointer. Replace it, clear it externally with `null` and remove it from the options. Check that a missing value never silently changes caller state.
- Verify Enter, Space, arrows, Home, End, repeated keys and typeahead. Skip disabled options, distinguish active and selected rows and keep the active row in view. Check empty and fully disabled lists.
- Verify the accessible name, invalid and required states, supporting text, unique IDs across instances and combobox/listbox relationships. Ensure focus stays on the trigger during keyboard navigation. Escape, blur, outside clicks and Tab dismiss without committing. Tab continues through the form.
- Confirm that the button never submits a form accidentally. A named field submits only a valid enabled selection while enabled. The caller handles required-field validation.
- Test popup placement in scrolling containers, at viewport edges and in a Modal. The menu must float without pushing content, remain usable after resizing and clean up listeners on close.
- Compare the Interactive, States and Layout stories in both themes. Run the [component tests](../../src/design-system/Select.test.tsx) and [browser scenarios](../../e2e/select.spec.ts) as part of [Manager verification](../../README.md#verification).

Search, asynchronous options, chips, an internal clear button and changes to Figma are outside this addition.
