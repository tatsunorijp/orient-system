# Orient System — Backend

Follow `../AGENTS.md` for product, architecture, language, and tooling guidelines. Write all files and artifacts in English regardless of the language of the request.

The backend is the source of truth for data and business rules. Implement use cases, persistence, authentication and authorization, public and administrative APIs, data validation, financial calculations, auditing, and external integrations here.

## Planned technologies

- Hono on Cloudflare Workers, deployed with Wrangler.
- Cloudflare D1 with Drizzle ORM and Cloudflare R2 for object storage.
- Better Auth for authentication, Zod for validation, and OpenAPI for REST API documentation.
- Vitest for automated tests.

Check each dependency for compatibility with Cloudflare Workers. Do not assume that Node.js APIs or traditional server infrastructure are available.

For details, start with the relevant backend files. If necessary, read only the applicable section of `../documentation/<feature>/BE/` or `../documentation/all/`.
