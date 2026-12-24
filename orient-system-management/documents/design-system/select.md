# Select

Import `Select`, `SelectProps` and `SelectOption` from the [design system entry point](../../src/design-system/index.ts). Use [Select](../../src/design-system/Select.tsx) for a single choice. In [Storybook](../../src/design-system/Select.stories.tsx), use **Interactive** for keyboard interaction and controls, **States** to compare field states, and **Layout** for constrained widths, long lists and Modal usage. Select the paintbrush in the preview toolbar to choose light, dark or system.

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

## Value and form submission

Supply a visible label and unique string values with caller-provided labels. Options may be disabled. A null value or a value missing from the options displays the placeholder and leaves caller state intact. Empty and fully disabled lists disable the trigger. With `name`, a hidden input submits only a valid enabled selection while the control is enabled. The caller validates required fields. `required` marks the label and sets aria-required. An error overrides supporting text. A ref targets the trigger.

## Interaction

Enter, Space and arrows open the list. Arrows wrap across enabled items. Home, End and typed prefixes move the active option. Enter, Space or clicking an enabled row commits the active choice and returns focus to the trigger. Browsing options or reselecting the current value never calls `onValueChange`. Escape, blur and outside clicks dismiss. Tab dismisses and continues through the form. Focus stays on the combobox during keyboard navigation. The native popover floats above clipping containers and flips upward when space is limited.

## Figma mapping

The [Orient/Select set](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3627) uses 44 px triggers, 38 px minimum rows and 18 px icons. The listbox scrolls at a maximum height of 226 px. The 320 px frame is a sample width. Placeholder and Selected have unbound Figma strokes in both themes. Their values match `--control-border`. The open state uses focus, selection, link and the medium elevation.

| State       | Light                                                                                        | Dark                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Placeholder | [50:3517](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3517) | [50:3572](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3572) |
| Selected    | [50:3525](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3525) | [50:3580](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3580) |
| Open        | [50:3533](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3533) | [50:3588](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3588) |
| Disabled    | [50:3552](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3552) | [50:3607](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3607) |
| Error       | [50:3560](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3560) | [50:3615](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=50-3615) |
