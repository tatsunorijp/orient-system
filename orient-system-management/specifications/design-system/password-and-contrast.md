# Design system follow-up — Password and contrast

Temporary implementation context; remove after review. Read the root and Manager AGENTS.md, then the relevant permanent guides in `orient-system-management/documents/`. Apply only the approved high-priority fixes. Work against the current repository, not an old scaffold.

## Source of truth

The project lead will supply the updated Orient System `.fig` export after running the local plugin. Inspect that actual export (or the corresponding accessible Figma nodes) before changing visual tokens. Confirm both themes, variant properties, color aliases and bindings. Do not treat a screenshot, old export or the expected values below as proof that the plugin ran successfully. Report any discrepancies and do not silently guess or overwrite unrelated styles. Keep the export outside Git; do not commit personal or sensitive data.

## 1. Extend TextField for password inputs

- Extend the existing `src/design-system/Fields.tsx` TextField with `type="password"`; do not create a second independent field implementation. The Figma `Orient/Password field` set is a visual reference for this variant, not a separate required React component.
- Accept and forward a React 19 `ref` to the actual HTMLInputElement (not a wrapper), preserving native input props and existing consumers. Keep the input mounted when toggling its type, so the value, focus behavior and form integration remain correct. Preserve `name`, `id`, `value`, `defaultValue`, `onChange`, `onBlur`, `required`, `autoComplete`, `disabled`, `readOnly`, accessible labels/descriptions and error state. Do not force an autocomplete policy; login callers can set `current-password` later.
- Password is masked by default. Add a trailing visibility button for password fields only (Eye when masked, EyeOff when revealed), using the verified Figma colors and layout. The button must have `type="button"` and a localized accessible name supplied by the caller (e.g. `showPasswordLabel` / `hidePasswordLabel`; use a clearly typed password-only API, with required labels if the toggle is present). Avoid hardcoded UI copy. A changing action name is sufficient; do not also use conflicting toggle semantics. Keep focus behavior predictable for mouse and keyboard. Disable the action when disabled; a field that becomes disabled must not display a revealed password. Read-only may allow visibility without editing. Never log, persist or copy passwords into a separate state variable. Store only visibility state. Ensure Enter in the input keeps native form behavior and clicking the toggle does not submit the form.
- Add EyeOff to the existing typed Lucide icon registry (`Icon.tsx`) using the installed package, and reuse existing Icon/field infrastructure. Match 44 px control height, 10 px radius, semantic colors, 18 px glyph and Figma spacing. The toggle needs a usable keyboard focus indicator and at least a 24 × 24 CSS px target; prefer full field height where layout permits. Reserve enough trailing space so error and visibility icons coexist without covering typed text. Keep leading-icon support and hint/error relationships intact. Respect existing class names and native props where applicable; avoid unrelated redesign.
- Provide colocated tests and stories for masked/revealed, placeholder, filled, focus, error, disabled and read-only, plus normal text/email regression. Cover native ref focus, controlled and uncontrolled values, keyboard operation, accessible action names, no accidental submission, disabled behavior, and error/help associations. Use fictional passwords in stories only. Verify in a browser at narrow widths, both themes and within a Modal if relevant.

## 2. Correct warning and Switch contrast

Expected Figma mapping after plugin execution (confirm in the supplied file):

| Token                        | Light                      | Dark                 |
| ---------------------------- | -------------------------- | -------------------- |
| `warningText`, `warningIcon` | Yellow700 #946200          | Yellow300 #FFD267    |
| `warningBackground`          | Yellow400 #F3BC35          | Yellow300 #FFD267    |
| `onWarning`                  | Teal900 #103536            | Teal900 #103536      |
| `warning`                    | alias to warningText       | alias to warningText |
| `switchTrack` (off)          | unchanged Slate500 #708484 | Slate500 #708484     |
| `switchThumb`                | unchanged white            | unchanged white      |

Preserve the original primitive palette; add Yellow700. Map Figma camelCase semantics to the existing kebab-case CSS variables in `tokens.css` and Tailwind `@theme inline`. Keep `--warning` compatible as the foreground alias. Audit existing use sites: foreground text/icons use their specific semantic roles; background uses warningBackground paired with onWarning. Do not blanket replace unknown warning fills. Do not change the brand primary color, checked Switch, unrelated tokens or disabled-opacity rules.

Slate500 is a refinement of the earlier Slate600 suggestion: its white-thumb contrast is approximately 3.95:1, against normal Dark surface #182526 approximately 4.00:1, and against muted Dark surface #263230 approximately 3.37:1. Slate600 fails the latter at about 2.72:1. Light warning foreground against white is approximately 5.24:1 and against Cream50 #FBF8F2 approximately 4.95:1. Teal900 against the bright warning backgrounds exceeds 7:1. Verify computed CSS rather than merely checking strings. Aim for WCAG AA 4.5:1 for normal text and 3:1 for necessary non-text controls/icons against adjacent colors (inactive/disabled controls have distinct exceptions). Check actual component state, background and focus visibility. The raw bright yellow fill is not a sufficient standalone warning indicator on white; pair it with the accessible icon/text.

Check existing Figma Switch Dark Off master bindings; the plugin updates the semantic variable and attempts to bind matching raw track fills, but reports ambiguous cases. If export shows stale/unbound visuals, report them for Figma correction rather than blindly copying an inaccessible value. Add a small contrast regression test or browser assertion for these exact semantic pairs. Do not introduce a dependency solely for a simple calculation. Preserve current behavior in both themes.

## 3. Finish and report

- Update only affected permanent guides, especially `documents/design-system/README.md`, component contract and known contrast issues. Record the confirmed visual mapping and any unresolved discrepancies. Keep documentation concise; no duplicate phase plan in permanent docs and no new AGENTS.md.
- Run `pnpm install --frozen-lockfile` if needed, `pnpm check`, `pnpm build`, `pnpm build:storybook`, and `pnpm test:e2e` after the builds. Keep Manager CI validation-only. Report actual results and unverified checks. Avoid backend changes, authentication implementation, router/query setup, deployment, Redux, new visual libraries and unrelated Phase 2 medium/low priority refactors.
- Keep this specification temporary until the lead reviews the corrections; do not remove other specifications as part of this task unless explicitly requested.
