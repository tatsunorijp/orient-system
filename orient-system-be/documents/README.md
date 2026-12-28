# Backend documentation

Use the [API contract](API-Contract.md) to integrate the Manager with the backend. It covers endpoints, access by role, request and response examples, and error handling.

## Backend decisions

These records explain accepted choices. See [Architecture](../../specifications/all/Architecture.md) for the current design and the [login index](../specifications/login/README.md) for behavior and validation.

- [001 — Worker runtime and module boundaries](001-worker-modules.md)
- [002 — Better Auth and atomic D1 writes](002-access-consistency.md)
- [003 — Session delivery, diagnostics and policy proposals](003-session-delivery.md)
- [004 — Catalog persistence and write boundaries](004-catalog-persistence.md)

## Verification

- [Backend testing and coverage](testing.md)
- [Staging provisioning, security, verification and recovery](staging.md)
