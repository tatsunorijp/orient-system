# Coding standards

## Language and naming

Write filenames, source, tests, comments and documentation in English, following the [repository instructions](../../AGENTS.md). Localized product copy is an intentional exception that belongs in translation resources. Use PascalCase for React components and component files, camelCase for functions and variables, `use` prefixes for hooks, and kebab-case for feature and documentation directories. Follow established conventions once adopted. Use `.tsx` for JSX, `.ts` otherwise, and `.test.ts(x)` / `.stories.tsx` for tests and stories.

## React and TypeScript

- Use function components, hooks and composition. Follow the Rules of Hooks. Keep render functions pure. Do not perform side effects during rendering.
- Keep business-specific decisions out of reusable UI. Extract presentation logic when a component becomes difficult to understand or test. Avoid creating a hook for every component.
- Prefer derived values over duplicated state and effects. Reserve effects for external synchronization. Clean up subscriptions and obsolete work.
- Use strict typing. Prefer `unknown` and narrowing for untrusted data. Avoid `any`, unsafe assertions and non-null assertions that hide invalid states. Model meaningful state alternatives explicitly where helpful.
- Keep public props small and explicit. Prefer native semantic elements and preserve necessary event, ref and accessibility behavior.
- Avoid premature memoization. Optimize based on measured performance or clear rendering costs.

## Imports and styling

Use relative imports within a feature and deliberate public entry points across boundaries. A root alias such as `@/` may be configured consistently for TypeScript, Vite and test tooling. Never bypass module boundaries with it. Avoid cyclic imports and unnecessary barrel files.

Use Tailwind and verified [semantic tokens](design-system/README.md#tokens) for visual work. Do not duplicate raw colors, typography or spacing across features. Keep component variants centralized and state-dependent styling declarative. Use plain CSS where it improves clarity (for example, theme variables or special layout rules). Do not introduce CSS-in-JS or a second styling system without a concrete need.

## Quality and security

Use ESLint, formatting, TypeScript checks and tests. Handle recoverable errors. Do not silently swallow failures. Do not log passwords, cookies, personal data or unredacted API payloads. Avoid secrets in browser code. Preserve backend permissions and financial rules. Use accessible labels, keyboard support, focus visibility and responsive content.

Keep changes focused. Update relevant tests and documentation, and disclose unfinished validation. Prefer simple implementations that can evolve rather than abstractions built only for hypothetical features.
