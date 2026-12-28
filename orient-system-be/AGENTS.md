# Orient System — Backend

## Confirmed stack

Use strict TypeScript, Hono on Cloudflare Workers, Wrangler, D1, Drizzle ORM and Kit, Better Auth, Zod, OpenAPI 3.1, Vitest, pnpm, ESLint, Prettier and GitHub Actions. Node.js runs tooling, tests and operator scripts. Verify Worker support before allowing Node APIs in production. Do not add a standalone server.

## Module boundaries

- Keep the modular monolith feature-oriented. Compose explicit factories in `apps/api/src/app.ts` and module entry points. Resolve bindings per request.
- Presentation handles HTTP and DTOs. Application coordinates use cases and ports. Domain owns policies and invariants. Keep both inner layers independent of frameworks, bindings and adapters.
- Infrastructure implements ports. Use public module APIs across features. Scope route policies explicitly and authorize on the server.
- Preserve guarded writes, atomic audit and revocation, and migration history. Keep secrets and raw exceptions out of logs. Keep issuance cleanup scoped to the confirmed new credential. See [session delivery](documents/003-session-delivery.md).

## Verification and references

Keep backend architecture decisions in [documents/](documents/README.md). Update the index when adding a decision. Group feature requirements, contracts and acceptance criteria under `specifications/<feature>/`.

Follow the [backend testing guide](documents/testing.md) for the pinned toolchain, focused tests and CI-equivalent verification. Use isolated local resources and avoid running the full suite twice. Follow the [staging runbook](documents/staging.md) for target checks and deployment. Keep CI validation credential-free. See [README](README.md) for setup and operator safeguards, [Architecture §§2–4](../specifications/all/Architecture.md) for boundaries and the [Manager API contract](documents/API-Contract.md) for exposed HTTP operations.
