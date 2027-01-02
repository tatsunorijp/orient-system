# 001 — Worker runtime and module boundaries

**Accepted**

Each installation needs one independently deployable API. Use strict TypeScript and Hono in a modular monolith on Cloudflare Workers. Keep the router graph static and resolve adapters from each request's bindings. Compose feature routers at the application boundary. Keep HTTP policies scoped to the clients that need them.

A separate Node service would add another runtime and deployment. A service per feature would complicate atomic writes and isolation. Keeping composition inside the first feature would force unrelated routes to inherit its access policy.

The Catalog module owns [media](006-media-recovery.md) and resolves D1 and R2 per request. The authenticated Manager policy applies to administrative previews and mutations. Only the literal media POST uses the bounded multipart parser in place of the JSON cap. The separate public GET checks effective publication at the database before reading private storage. The [menu](API-Contract.md#menu) uses the same publication rules. Only its public GET enables credentialless wildcard CORS. The exact administrative order PATCH has its own 128 KiB JSON reader. There is no public write, bucket proxy or alternate Worker.

The hourly handler runs independent Access, replay and media cleanup jobs. Await all three, log safe counters and fail the invocation on incomplete work. Maintenance can retire an expired reservation but has no permission to publish bytes or synthesize a staff mutation.

The Worker has a separate type check. Node runs tooling and operator scripts. New modules can use shared authentication and public module APIs while keeping their own use cases and persistence private. Review any Worker-compatible Node dependency explicitly.
