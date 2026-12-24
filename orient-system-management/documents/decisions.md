# Manager technical decisions

Use this record for the reasons behind choices that affect multiple features. The [package manifest](../package.json) lists installed dependencies.

## Independent installation and build

Each restaurant runs the same Manager code against its own backend. Public configuration selects the installation's API. This keeps customer settings out of shared code and avoids switching between restaurants in a running session.

The Manager has its own pnpm lockfile and validation workflow so frontend changes can be built and tested independently of the backend workspace. Vite produces a static SPA. Cloudflare Workers Static Assets is the [hosting target](architecture.md#hosting), with deployment still pending.

## Visual components

The Manager owns its components. Use Tailwind CSS and semantic CSS variables to reproduce the approved Figma design and share themes between the app, portals and Storybook. A ready-made visual library would introduce a competing set of styles. Evaluate accessible headless primitives only for a concrete interaction need and document the rationale.

Keep component-specific choices and Figma discrepancies in the [design system guide](design-system/README.md).

## Routing and server state

React Router runs in library mode with browser history. Nested routes share layouts and access checks without a routing server. TanStack Query owns server data, cancellation and invalidation. Keep each resource in one cache and avoid fetching it again in a route loader. Native Fetch and feature-owned decoders cover the current API. See [navigation](architecture.md#navigation-and-composition) and [state ownership](state-management.md).

## Client state and forms

Local React state, focused hooks and Context cover current UI needs. Do not introduce Redux or Zustand initially. Reconsider Redux Toolkit if client-owned workflows span features, such as offline drafts, multi-route editing or undo and redo. An approved store would own client state only. Adopting RTK Query would require revisiting the server cache decision.

React Hook Form and Zod remain proposals for Manager forms. Evaluate them against real validation and editing requirements before adoption.
