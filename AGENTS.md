# Orient System

Orient System simplifies day-to-day restaurant operations by bringing them together in one place. The first customer is Orient Food, a Japanese restaurant in Paraguay. Keep the product reusable across restaurants, business models, and operating practices. Treat Orient Food's specific needs as installation settings. Do not turn them into general product rules.

Deliver usable features in increments. Keep the system secure, scalable, maintainable, and easy to test.

## Language

Write all files and artifacts in English, regardless of the language the user speaks or writes. Apply this rule when creating, editing, or generating content, including file names, code, comments, tests, documentation, examples, diagrams, and reports. Preserve proper names, technical identifiers, and data whose exact values matter. The conversation may continue in the user's language.

## Architecture and responsibilities

Each restaurant has an independent single-tenant installation with its own domain, public website, Manager, backend Workers, database, object storage, environment variables, secrets, and settings. Never share runtime resources or data between restaurants.

- [Manager instructions](orient-system-management/AGENTS.md) cover the responsive management application, including its design system.
- [Backend instructions](orient-system-be/AGENTS.md) cover the backend, the source of truth for data and business rules.

Use strict TypeScript, pnpm and GitHub Actions for continuous integration. Check the layer instructions for specific technologies. Follow explicit project decisions, then current feature specifications, then general guidance. Older proposals and incidental dependencies cannot override confirmed decisions. Surface unresolved conflicts before changing product behavior or the stack.

## Finding and maintaining context

Keep working instructions in these three AGENTS.md files. Use each package README for setup and commands. Record lasting behavior, conventions and decisions in the responsible package's `documents/` directory.

Read only the implementation context relevant to the active task. Do not inspect specifications belonging to unrelated features or application layers unless required by an explicit dependency.

- For Manager work, use the [Manager documents](orient-system-management/documents/README.md). Temporary implementation material lives in `orient-system-management/specifications/`.
- For backend work, use the [backend decisions](orient-system-be/documents/README.md) and the relevant feature in `orient-system-be/specifications/`.
- For shared context, consult [product scope](specifications/all/Product.md), [functionality](specifications/all/Functionalities.md), [architecture](specifications/all/Architecture.md), [models](specifications/all/Models.md) or [API](specifications/all/API.md).
