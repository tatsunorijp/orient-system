# Orient System — Manager

Follow `../AGENTS.md` for product, architecture, language, and tooling guidelines. Write all files and artifacts in English regardless of the language of the request.

The Manager is the responsive web application that owners, administrators, and staff use to run the restaurant day to day.

## Planned technologies

- Build the interface with React, TypeScript in strict mode, and Vite.
- Use Tailwind CSS and reuse components from the project's design system. Consult Figma for the screens and states relevant to the task.
- Use React Router for navigation and TanStack Query to fetch, update, and cache server data.
- Use Vitest for unit and component tests and Playwright for end-to-end flows.

## Backend integration

Use the REST API according to the feature's OpenAPI contract. The backend is the source of truth for data, business rules, permissions, and financial calculations. Use client-side validation to guide users and handle server error responses.
