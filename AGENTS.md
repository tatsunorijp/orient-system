# Orient System

Orient System simplifies day-to-day restaurant operations by bringing them together in one place. The first customer is Orient Food, a Japanese restaurant in Paraguay. Keep the product reusable across restaurants, business models, and operating practices. Treat Orient Food's specific needs as installation settings. Do not turn them into general product rules.

Deliver usable features in increments. Keep the system secure, scalable, maintainable, and easy to test.

## Language

Write all files and artifacts in English, regardless of the language the user speaks or writes. Apply this rule when creating, editing, or generating content, including file names, code, comments, tests, documentation, examples, diagrams, and reports. Preserve proper names, technical identifiers, and data whose exact values matter. The conversation may continue in the user's language.

## Architecture and responsibilities

Each restaurant has an independent single-tenant installation with its own domain, public website, Manager, backend Workers, database, object storage, environment variables, secrets, and settings. Never share runtime resources or data between restaurants.

- `orient-system-management/AGENTS.md` covers the Manager, the responsive web application for restaurant management.
- `orient-system-be/AGENTS.md` covers the backend, the source of truth for data and business rules.

Use strict TypeScript, pnpm and GitHub Actions for continuous integration. Check the layer instructions for specific technologies. Follow explicit project decisions, then current feature specifications, then general guidance. Older proposals and incidental dependencies cannot override confirmed decisions. Surface unresolved conflicts before changing product behavior or the stack.

## Finding context

Use `specifications/` for temporary development material. As features mature, move lasting guidance to the responsible Manager or backend module. Use feature Markdown files for behavior and decisions, READMEs for setup and usage, and AGENTS.md files for concise working instructions and links.

For each request, identify the feature and layer involved. Consult documentation only when it helps with the task.

1. Start with the feature's documentation in the responsible module and any current material under `specifications/`. Follow the relevant index. For example, `specifications/login/BE/README.md` guides you through the login backend documentation.
2. For general questions, choose the relevant file in `specifications/all/` from `Product.md`, `Functionalities.md`, `Architecture.md`, `Models.md`, and `API.md`.
3. Search for specific headings or terms and read only the sections you need. Expand the search if context is missing or a discrepancy affects the request. Avoid loading all documentation for every task.
