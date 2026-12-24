# Components and Storybook

Temporary execution context. The actual Figma component inventory supersedes the checklist below.

## 1. Preliminary inventory and sequence

Prior design discussions identified the following families. Confirm their existence, naming, variants, sizes, states, and exact values in Figma before implementation. Do not infer that every listed family has a separate React component.

| Order | Candidate family | Verification focus |
| --- | --- | --- |
| 1 | Color, typography, spacing, radii, shadows | Foundations, semantic roles and modes; not necessarily React components |
| 1 | Icons / icon assets | Exact glyphs, sizes, stroke, currentColor and accessible usage |
| 2 | Button (primary, secondary, tertiary), icon-only controls where present | Variants, sizes, icon positions, states, focus and content layout |
| 2 | Text fields (password only if confirmed) | Label, placeholder, supporting/error text, state, leading/trailing controls |
| 2 | Card, separators | Surface, spacing, shadow, outline and composition |
| 2 | Switch | Checked, disabled, label and keyboard semantics |
| 3 | Tabs | Selection, overflow and keyboard behavior |
| 3 | Multi-select | Options, selection, keyboard/focus, disabled and empty states as applicable |
| 3 | Sidebar item | Active/collapsed states, icons and link semantics; no full app sidebar |
| 4 | Toast | Feedback variants, placement, dismissal and announcement behavior as confirmed |
| 4 | Modal | Accessible overlay, card, close control and the Figma backdrop/blur |
| 4 | Alert | Modal composition, title/subtitle/description, optional action controls, confirm/cancel |

Implement any additional existing approved components discovered by the audit only when within Phase 2 scope. Do not create components solely to fill hypothetical folders. Where Figma is incomplete, identify the blocked component or variant; do not invent a visual pattern. Verify the previously approved removal of decorative confirmation icons and alignment of actions against the latest Figma when examining Alert usage; do not create the deletion workflow itself.

## 2. Component organization and API

Example structure for a real component:

```text
src/design-system/components/Button/
├── Button.tsx
├── Button.test.tsx
├── Button.stories.tsx
└── index.ts
```

Add component-specific CSS or types only when justified. Export a deliberate public API; keep private helpers internal, avoid circular dependencies and avoid global barrels that expose unrelated internals. Components may compose other design-system components; neither they nor their runtime dependencies may import `app`, `features`, backend code, application routes, TanStack Query or business rules. Generic utilities in `shared` are permitted when genuinely generic. Avoid coupling UI to localization frameworks or domain models; receive copy and events through props.

Use strict, explicit props and native HTML semantics. Extend suitable native element props when that preserves expected accessibility/event behavior, with documented exceptions. Prefer controlled selection/open/value props for interactive components where caller ownership is required; uncontrolled variants only if useful and consistently defined. Avoid mirroring props into state. Do not perform API requests or business validation in components. Avoid new dependencies for trivial conditional classes. Use stable data attributes for variant/state styling where useful. Preserve focus outlines, `disabled`, `aria-invalid`, labels, and appropriate accessible names. Avoid inaccessible nested interactive elements. Decorative icons use `aria-hidden`; icon-only actions require an accessible name. Button defaults to `type="button"` unless explicitly used as submit; verify link vs button semantics.

## 3. Composite behavior and accessibility

Behavior is not fully specified by screenshots. Choose standard accessible behavior consistent with the approved design, and document decisions not explicitly specified. Test keyboard and pointer interaction, focus management, long content, narrow layouts and both themes. Avoid arbitrary ARIA roles and unnecessary custom replacements for native controls.

- Text fields: programmatic labels, associated descriptions/errors, sensible native types and autocomplete passed through; no business-specific validation. Password visibility control only if supported by the design and with an accessible toggle name.
- Tabs: use a tablist/tab/tabpanel pattern only for actual in-page tab panels; support keyboard navigation, focus and selection. Do not impose tab semantics on navigation links.
- Switch: use suitable native control or correct switch semantics, clear accessible name and checked state; test keyboard activation.
- Multi-select: pick an appropriate accessible pattern based on actual interaction (checkbox list, multi-select listbox or combobox where justified). Support selected state, keyboard navigation, focus and escape behavior as applicable. Do not invent search or asynchronous features.
- Sidebar item: support actual navigation semantics (e.g. link and current-page indicator) without importing React Router; ensure collapsed/icon-only usage has a name. Do not implement the whole sidebar in this phase.
- Toast: use appropriate live-region behavior and avoid moving focus on ordinary status updates. Do not auto-dismiss important information without an accessible alternative; avoid duplicate announcements. Follow confirmed design/behavior or document unresolved timing.
- Modal: compose accessible dialog primitives; use labeled dialog semantics, manage initial focus and restore focus on close, contain focus, block background interaction/scroll appropriately, and handle Escape and backdrop dismissal according to approved behavior. Explicit close affordance is required where shown. Preserve the overlay/card style and responsive content with scrolling. Choose native dialog or a justified accessible headless primitive after verifying requirements rather than hand-building unsafe focus trapping. Test portals in both themes.
- Alert: reuse Modal rather than duplicate overlay, stacking or focus logic. Expose title, optional subtitle/description and configurable actions. Confirmation executes only from an intentional action, never backdrop/Escape; cancellation restores previous UI. Use alertdialog semantics only for urgent decision-required cases. Support optional hidden actions without leaving focus/keyboard traps. Keep async business operations and error handling in callers, not the generic Alert. Do not build product-deletion or login-recovery screens.

## 4. Storybook

Configure Storybook for the existing React/Vite application using versions compatible with the pinned toolchain. Verify compatibility against official documentation and installed peer dependencies; record additions and rationale. Use existing Tailwind entry and tokens in preview. Avoid a second stylesheet or theme system. A Storybook toolbar or equivalent local control should apply the same theme scope/provider as the Manager, including portals. Keep preview-only fixture code separate from runtime exports.

Add one or more meaningful stories per verified component, covering the Figma variants, sizes and states, long content where useful, and representative responsive examples. Demonstrate light/dark mode, keyboard/focus state and interactive behavior through stories or tests. Use realistic but fictional neutral sample content; no actual customer data, credentials, backend calls or product-specific screens. Use controls for meaningful props, not arbitrary visual knobs that bypass tokens. Document public component usage and known limitations. Run a static Storybook build in CI; do not deploy or publish it. Choose scripts such as `pnpm storybook` and `pnpm build:storybook`, documenting the actual names in README. Keep Storybook dependencies and generated output out of runtime bundle and Git. Integrate new TypeScript/ESLint/Prettier/ignore patterns without excluding source or stories from validation.

## 5. Review criteria

Each completed component has a traceable Figma reference, verified semantic styling for both modes, accessible props/behavior, a story and relevant tests. A component not supported by available evidence is reported as blocked, not marked complete. No full application screens, authentication or deployment work.
