# Configuration, HTTP and session infrastructure

## Runtime configuration (proposed)

Use a small public runtime JSON configuration served by the same Manager installation (for example `/config.json`, schema `{ "apiBaseUrl": "https://localhost:8787" }`). Read and validate once at startup or at the configuration boundary before any API request. Do not hardcode a production URL, customer identifier or API secret. Do not implement a tenant selector. Commit an example with the local URL and instructions to supply the real file for local development; keep per-installation values out of Git. Ensure the example and ignored-file convention work with Vite public assets and the static build. Do not configure a Worker or deploy it in this phase.

Reject missing/invalid JSON, invalid or non-HTTPS URLs, embedded credentials, query strings, fragments and unexpected paths. Use an absolute HTTPS API origin normalized once, not a URL computed from arbitrary route/user input. Treat configuration failures as actionable setup errors with retry or clear recovery instructions. The public placeholder may render without an API; protected content cannot. No silent production fallback or default authenticated session. Serve configuration with an appropriate revalidation/no-store policy when hosting is implemented; test local config reading without real infrastructure.

The backend README specifies `https://localhost:8787` and an exact local Manager origin `https://localhost:5173`. The existing Vite setup is HTTP. Document a local-only HTTPS setup with a trusted development certificate (explicit local file paths/config, not committed keys), or document the preparation as pending if it cannot be verified. Preserve exact origins, secure cookies and same-site HTTPS. Do not change backend CORS or cookie policy, invent remote domains, disable TLS checks globally, or claim real cookie validation. Use mocked HTTP/session responses in this phase's automated tests. Real HTTPS login integration is Phase 4. Keep `pnpm dev`, app build and Storybook usable locally without requiring an API for the public placeholder.

## Shared transport

Implement a small typed client around browser Fetch, with validated API origin injected from configuration. Use relative API paths (explicitly reject arbitrary/external destinations and ensure the resolved origin equals the configured origin); allow only the documented methods needed by the client. Include `credentials: "include"`; never add a bearer token, read an HttpOnly cookie or set the forbidden `Origin` header manually. The browser supplies Origin. Send JSON content type only when sending JSON; preserve AbortSignal. Use `cache: "no-store"` for private reads and reject unexpected redirects so credentials are not forwarded by client policy. No automatic mutation retries, storage persistence, refresh-token mechanism or global 401 redirect interceptor.

Normalize errors by status and stable code, with optional request ID (`X-Request-Id` / application envelope) and Retry-After. Differentiate transport/network failure, cancellation, malformed/unexpected response, and HTTP error. Parse unknown JSON with explicit narrowing/decoders; do not cast an arbitrary server payload to a trusted DTO. Allow feature-owned decoders for successful responses, including non-enveloped native responses in the future. Preserve HTTP status even for non-JSON errors. Do not assume all endpoints share a single response envelope. Never log raw payloads, cookie values, passwords or user profiles. Display localized/safe messages rather than blindly rendering arbitrary server text. Use abort signals from query functions; clean up obsolete work. Prefer explicit functions over a generic repository or class hierarchy.

## Backend authority and session API

Source: `orient-system-be/specifications/login/03-API.md` and OpenAPI generated with `pnpm --silent openapi` in `orient-system-be`. Verify actual schema before implementation. Relevant implemented endpoints:

| Method | Path | Phase 3 behavior |
| --- | --- | --- |
| GET | `/api/v1/admin/session` | Implement the read-only session query. |
| POST | `/api/auth/sign-in/email` | Phase 4; native success `{ "redirect": false }` and cookie. |
| POST | `/api/auth/sign-out` | Phase 4; native `{ "success": true }` and cookie removal after verified revocation. |
| PATCH | `/api/v1/admin/users/me` | Later feature; no mutation here. |
| PATCH | `/api/v1/admin/users/{id}` | Later feature; no mutation here. |

Session response is `{ "data": { "user": UserDTO, "expiresAt": string } }`. `UserDTO` contains `id`, `name`, `email`, `role` (`owner` | `admin` | `user`), `isActive`, `lastLoginAt` (nullable), `createdAt`, `updatedAt`; timestamps are RFC 3339 UTC. Decode required fields, roles, active identity and valid expiration; no claims, grants or feature flags. Do not silently accept malformed or inactive identity as authenticated. Server owns authorization. Do not duplicate the session identity into Context, localStorage or a separate global store. The server sets the host-only Secure, HttpOnly, SameSite=Lax session cookie for exactly seven days; GET does not renew it. The client may conservatively stop showing protected content after the reported expiry and recheck the server, but never extend the deadline or fabricate a server error code.

## Query policy and session states

Use TanStack Query as the sole server-state cache. Use a stable session key owned by the access feature and a query function forwarding its AbortSignal. Use no persistence. Choose explicit, documented staleness/refetch behavior: revalidate on entering a protected boundary and on focus/reconnect as appropriate; avoid polling or an unbounded retry loop. Session errors should require a manual retry except for explicitly justified bounded transient retries. Do not retry 401, 403 or validation errors. Configure normal future queries according to resource behavior; avoid treating a single global stale time or retry policy as universally correct. Mutations remain out of scope.

| State | Interpretation / behavior |
| --- | --- |
| Pending with no verified identity | Loading; do not render protected UI. |
| Valid session | Render protected layout. Background refetch does not create a second user store. |
| 401 `UNAUTHENTICATED` | Clear access state, deny protected UI and redirect; do not claim expiration. |
| 401 `SESSION_EXPIRED` | Same denial and redirect, with distinct expiration message. |
| 403 `FORBIDDEN` or `CSRF_INVALID` | Permission/configuration error; do not infer logout or revoke session. |
| Network failure, 5xx, malformed payload | Recoverable error, no authenticated assumption and no false logout. |

Treat unexpected 401 shapes as unverified session access and deny protected content; do not invent a known code. Never permit stale cached success to win over a definitive 401 or invalid session payload. Preserve only valid session identity while appropriate; on unresolved lookup failure show a retry/error instead of redirecting to login. Do not cache a private session across installations or reloads. The query lifecycle must support cancellation and clearing of private cache at confirmed identity loss or change; avoid loops caused by clearing the active session query and immediately refetching. For Phase 3 test the boundary with isolated mocked queries, including late success after invalidation; Phase 4 will wire login/logout success, cancellation and cache clearing into the actual mutations. Keep generic transport independent of auth and router. No credentials or auth mutations in Phase 3.
