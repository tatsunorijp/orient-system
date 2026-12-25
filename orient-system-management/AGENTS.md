# Orient System — Manager

Follow the [repository instructions](../AGENTS.md) throughout this package, including `src/design-system/`. Use the [Manager README](README.md) for setup and the [documents index](documents/README.md) for the relevant standards and decisions.

## Implementation

- Use React, strict TypeScript, Vite, Tailwind CSS and pnpm. Keep feature APIs explicit and separate presentation, feature logic and data access.
- Follow the [state ownership rules](documents/state-management.md). Use React Router for navigation and TanStack Query for server state. Keep local state local and use Context for simple shared UI state. Adding a global store requires an approved decision.
- Use the backend's versioned OpenAPI contracts. Keep business rules and authorization on the server. Never persist credentials, authentication tokens or private query data in browser storage. Keep session updates in the auth feature. Use its [private query and mutation helpers](documents/state-management.md#private-queries-and-mutations) for protected operations.
- For visual work, follow the [design system guide](documents/design-system/README.md). Verify the relevant Figma nodes in both themes. Use our own components, semantic tokens and the inherited document theme. Keep business logic and network access out of the design system. Preserve accessible names, keyboard behavior and responsive layouts. Maintain stories and tests alongside components.
- Keep Storybook examples focused on individual components. Group variants with their component, such as password inputs under Fields. Include only the supporting controls needed to demonstrate behavior, such as a button that opens a dialog. Do not publish component compositions, usage scenarios or test fixtures as stories. Use Playwright to test the existing stories and keep extra test setup in the tests.

## Documentation and scope

Keep lasting guidance in `documents/` and update its index when adding a topic. Use `specifications/` only for temporary implementation context grouped by feature. Consult a specification when the task calls for it. A past plan does not authorize new work.

Before retiring a specification, transfer accepted decisions and usage guidance to the relevant document and capture expected behavior in tests. Keep the application, tooling and permanent guides usable after the temporary files are deleted.

## Verification

Run `pnpm check` and `pnpm build` from this package. Follow the [testing guide](documents/testing.md) for browser and catalog coverage. Update affected documentation and tests. Report failed or skipped checks.
