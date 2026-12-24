# Orient System — Manager

Follow [repository instructions](../AGENTS.md). Write project files and artifacts in English. Keep the Manager reusable across independent restaurant installations.

## Stack and boundaries

- Use React, strict TypeScript, Vite, Tailwind CSS and pnpm. React Router and TanStack Query are the planned navigation and server-state tools; integrate them in the application-core phase.
- Organize by feature. Separate presentation, feature logic and data access where useful. Use public feature entry points; avoid cycles and speculative abstractions.
- Keep server state in TanStack Query, local state local, and simple shared UI state in Context. Do not introduce Redux or another global store without an approved decision.
- Treat the backend as the source of truth. Follow versioned OpenAPI contracts; never persist authentication tokens in browser storage.
- Use the project's own design system, semantic tokens, accessible HTML and responsive layouts. Do not introduce ready-made visual component libraries or invent Figma values.

## Find context

Start with [documentation/README.md](documentation/README.md). Read only the files relevant to the task and the applicable specifications under `../specifications/`. Consult Figma when implementing approved visual work. Do not implement later phases without explicit scope.

## Verification

Run `pnpm check` and `pnpm build` after initialization. Add or update relevant tests and documentation; report failed or unverified checks. Follow the current [implementation plan](documentation/implementation-plan.md).
