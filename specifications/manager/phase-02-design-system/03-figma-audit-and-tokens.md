# Figma audit, tokens and themes

Temporary execution context. Do not treat example names or the preliminary inventory as extracted Figma data.

## 1. Design source and audit

- [Components page](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=1-2), file key `iEUU5UY7G1kyafpqGsN2Jj`, node `1:2`.
- [Screens page](https://www.figma.com/design/iEUU5UY7G1kyafpqGsN2Jj/Orient-System?node-id=0-1), node `0:1`: use only to cross-check component usage and intended behavior. Do not implement screen flows in this phase.
- The page listing was verified. Detailed inspection was rate-limited on the Starter plan; the following audit is still necessary.

Use the available Figma MCP or an authorized Figma export. Start with page metadata; inspect relevant component sets and individual nodes in manageable batches. Retrieve variable collections, mode values, aliases, styles, properties, variant definitions, effects and icon/vector assets. A screenshot alone is insufficient to certify exact values or all modes. Use the current design-to-code guidance when using Figma's design-context tools. Do not modify the design file.

Record a working inventory (table or structured file) with Figma node/variable IDs and links, collection and mode, actual value or alias, CSS token/component mapping, variants and states, screen usage where useful, and status: verified, missing or conflicting. Capture typography family, weight, size, line-height and letter-spacing; spacing, dimensions, radius, shadow layers, border widths, opacities and icon sizes. Preserve alpha and unit semantics; convert Figma px to CSS rem only with a documented baseline and test visual equivalence. Verify font availability/licensing; do not invent a font or redistribute unauthorized font files. Prefer the project's own icon assets; use Lucide only when the actual glyph matches the design or an alternative is explicitly approved. Review representative light and dark frames.

Resolve aliases transitively, verify modes independently and distinguish intentional fixed colors from theme-dependent colors. If a visual node has raw styles not covered by existing variables, record the discrepancy before adding a new token. Do not extract colors by eye, rely on approximate screenshots, assume Figma's default mode represents both modes or reconstruct unavailable variants from memory. If access is blocked, request a structured variables/styles export with all modes and component property/variant metadata plus reference screenshots or relevant vector assets. Do not use sample values as production defaults.

## 2. Token architecture

Use three conceptual levels, introducing component-scoped aliases only when there is a meaningful need:

```text
Figma primitives -> CSS primitive variables
                 -> CSS semantic aliases (per theme)
                 -> Tailwind semantic utilities / component CSS
```

- Primitive tokens: raw palette, spacing, type scales, radii, shadows and other verified values. Keep names stable and map them back to the source. Primitive color names such as Gray100 or Green100 are illustrative of the earlier design convention; verify exact names and values in Figma.
- Semantic tokens: roles such as surface, text, icon, border, action, selection, focus and feedback. Map each role to its actual primitive or verified value for each theme. Avoid duplicating raw palette values in components. Examples of CSS naming conventions are `--ds-color-text-primary` and `--ds-color-surface-primary`; these are naming examples, not a token inventory.
- Component tokens: use a local semantic alias for a component-specific state only if the Figma design or a reusable contract justifies it. Prefer shared roles when equivalent. Do not create one token per CSS declaration.

Separate primitives from semantic mappings, e.g. `tokens/primitives.css`, `tokens/semantics.css` and `themes/` for mode-specific aliases. Additional files may split typography, spacing or effects if it makes real maintenance easier. Document one source of truth per value. Use CSS variables as runtime values; avoid separate duplicated TS color tables.

For existing Tailwind v4, integrate semantic CSS variables through the appropriate CSS-first mechanism (e.g. `@theme inline` for utilities referring to variables that change by theme). Verify the generated utility actually resolves to the active semantic value; import token and theme styles via the existing global stylesheet and share that entry with Storybook. Avoid incompatible Tailwind v3 configuration assumptions. Component and feature code should use the semantic utilities or semantic CSS variables, not raw color literals or unapproved default palette utilities. Do not construct Tailwind class strings dynamically when they cannot be statically detected. Keep complete variant classes or use CSS/data attributes. Keep typography, spacing and radii aligned with verified tokens rather than arbitrary values.

## 3. Light/Dark theming

- Keep the brand color unchanged between Light and Dark wherever the approved Figma design says so. Use explicitly fixed tokens for intentional exceptions, not hidden conditional styles.
- Resolve the theme at a single documented DOM scope, preferably the application document root via a `data-theme` attribute. Set the corresponding `color-scheme` to align native form controls. Ensure overlays/portals inherit the active theme; use the same mechanism in Storybook.
- A component must not branch on theme to choose colors. CSS semantic aliases change automatically; use explicit theme-specific visual assets only where the design genuinely requires them.
- Provide a focused theme API/provider and hook only where consumers need to read/change preference. Suggested behavior, unless existing requirements say otherwise: respect OS preference initially, allow explicit light/dark selection and optionally system mode, persist only the non-sensitive theme preference locally. Document this as an implementation decision; no authentication data or server state in storage. Handle missing/blocked storage and `matchMedia` gracefully, react to system changes while following system preference, and avoid unnecessary re-renders. Ensure the effective theme and the preference are distinct. Do not implement a settings screen or invent a visual theme selector if absent from Figma.
- Establish the theme before the first visible application paint when feasible; avoid theme flash. Keep DOM effects centralized, SSR-independent and testable. Avoid global side effects from importing a component. If the initial paint solution uses inline script, document implications for future CSP rather than weakening security headers.
- Validate readable text, icons, borders, focus and interactive state contrast in both modes, including disabled/hover/pressed/error states. Preserve the previously requested semantic text/icon contrast corrections. Report any Figma accessibility conflict and propose a targeted change rather than silently redesigning it.

## 4. Evidence required before visual implementation

A verified mapping must cover the tokens and modes actually used by each component. Produce a concise permanent token/theming reference after implementation with links and naming rules, not a copy of the raw audit or this temporary task. Test representative aliases and runtime theme switching. In the handoff, identify any missing source values and unimplemented components explicitly.
