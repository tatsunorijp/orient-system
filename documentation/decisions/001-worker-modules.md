# 001 — Worker runtime and module boundaries

**Accepted**

Each installation needs one independently deployable API. Use strict TypeScript and Hono in a modular monolith on Cloudflare Workers. Keep the router graph static and resolve adapters from each request's bindings. Compose feature routers at the application boundary. Keep HTTP policies scoped to the clients that need them.

A separate Node service would add another runtime and deployment. A service per feature would complicate atomic writes and isolation. Keeping composition inside the first feature would force unrelated routes to inherit its access policy.

The Worker has a separate type check. Node runs tooling and operator scripts. New modules can use shared authentication and public module APIs while keeping their own use cases and persistence private. Review any Worker-compatible Node dependency explicitly.
