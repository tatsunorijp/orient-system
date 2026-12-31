# Restaurant Management System — Architecture

**Version 0.4** · Confirmed backend architecture and planned extensions · [Product](Product.md) · [Models](Models.md) · [API](API.md)

## 1. Core decisions

Use a single-tenant architecture with one instance per customer, a common management codebase, and a website repository per customer. The pilot uses two repositories. Each instance has its own domain, dedicated Cloudflare resources, and relational database. Build the backend as a modular monolith with versioned REST. Each website has its own design and code. Avoid customer forks of the management system. The MVP excludes WhatsApp API and AI dependencies, ProductVariant, and a Payment entity. Deliver incrementally, with full access management in a later phase. Protect all remote administrative environments. Future integrations must reuse use cases and avoid direct table access.

![Cloudflare architecture for one instance](assets/cloudflare.svg)

## 2. Confirmed backend stack and planned clients

| Area | Tool | Rationale |
|---|---|---|
| Language | TypeScript (strict) | Types, async/await, Workers ecosystem, and one language across web and backend |
| Public website | Independent per customer | Visual integration and stack selection deferred |
| Manager | React + Vite | Responsive SPA and reusable components |
| Manager UI | Tailwind CSS + the Manager's own design system | Accessible, reusable components built for the product |
| Navigation | React Router | Protected client-side administrative routes |
| Remote state | TanStack Query | Caching, invalidation, polling, and error states |
| Backend | Hono on Workers | Web standards runtime, routes, and middleware |
| Validation and contracts | Zod + OpenAPI 3.1 | Runtime validation and versioned contract |
| Persistence | Drizzle ORM + Drizzle Kit | Typed schema and D1 SQL migration generation |
| Database | Cloudflare D1 | Relational SQLite with an independent binding |
| Media | Cloudflare R2 | Separate bucket per instance |
| Build and dependencies | pnpm with a backend workspace and a separate Manager package | Independent lockfiles and tooling |
| Build and CI | Wrangler + GitHub Actions | Local bundling and validation without deployment |
| Tests | Vitest, Workers test environment, and Playwright | Unit, realistic integration, and E2E tests |
| Quality | ESLint, Prettier, tsc | Consistency and static analysis |
| Authentication | Better Auth | Email and password, independent sessions and D1 persistence |

The [backend manifest](../../orient-system-be/package.json) pins versions. Cloudflare Workers is the production runtime. Node.js runs tooling, tests and administrative scripts. Verify Worker compatibility before using Node APIs in a request or scheduled handler. Client and future infrastructure proposals do not change these decisions.

## 3. Two repositories and their boundaries

![Organization of the two repositories](assets/repositories.svg)

### 3.1. Public website — `OrientFoodSPA` (existing)

Customize each customer's design, branding, logo, cover image, layout, copy, social links, and SEO in their website repository. Exclude mandatory visual templates, page editors, backend-configurable design tokens, and WebsiteSettings. Leave the existing website unchanged in this phase. Build independent websites for other customers. Each project chooses its stack and internal structure. The pilot uses the existing website and the common management repository. Additional customers can increase the total repository count.

The website consumes only documented public endpoints, using an API base URL configured per deployment. Products, prices, availability, and hours can be dynamic. Never access the schema directly, include administrative secrets, or call private endpoints. Use versioned OpenAPI and consumer tests at integration time. The existing WhatsApp link remains independent of Meta integration.

### 3.2. Common repository — Orient System

- `orient-system-management/` contains the [Manager SPA](../../orient-system-management/README.md) and its own package manifest and lockfile. It uses the Backend sign-in response and session verification API.
- `orient-system-be/` is one pnpm workspace with a single package manifest and lockfile. `apps/api/src/index.ts` exposes fetch and scheduled cleanup. `app.ts` composes Hono and the access router. `shared/` contains HTTP helpers and Manager policies.
- Backend `packages/access/` owns framework-independent role values, `packages/contracts/` holds Zod and OpenAPI, and `packages/database/` holds the Drizzle schema and migrations. Both are source directories. `infrastructure/scripts/` contains operator entry points. `tests/` exercises the Worker and isolated D1 databases.
- [Manager documents](../../orient-system-management/documents/README.md) and [backend decisions](../../orient-system-be/documents/README.md) hold lasting guidance. Each package keeps feature specifications in its own `specifications/` directory. The repository's `specifications/all/` directory contains shared product and technical context.
- Backend and Manager validation run independently in `.github/workflows/backend.yml` and `.github/workflows/manager.yml`.

The Manager consumes the generated [access contract](../../orient-system-be/documents/API-Contract.md). Keep private manifests, credentials, dumps and per-installation data outside Git. Version public contracts before website integration.

## 4. Internal backend architecture

![Backend layers](assets/backend-layers.svg)

Organize by module and separate responsibilities as follows.

- **Presentation/HTTP** handles Hono, Zod validation, DTOs, middleware, authentication, and error mapping.
- **Application** owns use cases (CreateOrder, UpdateOrder, ReopenOrder, ChangeAvailability, RecordPayment), action authorization, unit-of-work coordination, and ports.
- **Domain** defines order, pricing, state, hours, and permission rules independently of Hono, Drizzle, and Cloudflare.
- **Infrastructure** implements the interfaces used by the application with D1/Drizzle, R2, an authentication adapter, a clock, UUIDs, and logging.

Direct dependencies toward the domain. The composition root injects implementations through simple factories. Introduce interfaces and classes where they isolate I/O or simplify testing. Modules communicate through use cases and ports. Avoid accessing another module's tables without a contract. Run one backend Worker per customer without a permanent Node server. Test domain and application logic with fakes and an injected clock.

### 4.1. Incremental access with Better Auth and authorization

Login is the first backend feature. Bind each request to its installation and resolve dependencies through the module factory. Register independent routers at the application root. Request IDs, structured logging, error handling and response hardening apply globally. Only the authentication and administrative groups opt into the Manager origin, credentialed CORS, no-store and 8 KiB limit. Protect administrative routes and logout with the same session guard.

Use the server-validated actor and current role. `owner` and `admin` have equal authority, including peer edits. Only the Owner will control feature activation. Grants, flags and user dashboards are deferred. No test actor is mounted. Keep remote administration behind a private perimeter pending staging checks.

Better Auth manages email credentials and independent sessions. Each session expires after exactly seven days without renewal. Logout revokes one session. Lockout, deactivation and recovery revoke all sessions. See the [access integration](../../orient-system-be/documents/002-access-consistency.md) and [decisions](../../orient-system-be/documents/README.md) for the security boundaries and upgrade checks.

### 4.2. D1, concurrency, and consistency

The D1 binding lacks interactive `BEGIN/COMMIT` transactions. `batch()` runs statements in a transaction and rolls back on error. **An UPDATE affecting zero rows does not automatically raise an error.** Grouping a conditional UPDATE with a history INSERT alone is insufficient. Use SQL, constraints, or triggers to abort the entire mutation on a failed precondition, or condition every effect and verify the result. Access uses write guards, triggers and conditional audit inserts. Validate the pattern for each new invariant. Never read, check, and write without concurrency protection.

Require atomicity for order numbering, order creation with items, history and idempotency, expectedVersion updates, reopening, payments or reconciliation with version updates, critical auditing, last Owner protection, and replacement of hours or permissions. Use parameterized SQL, indexes, and checks. Verify concurrency in D1 tests. Generate migrations with Drizzle Kit and apply them with Wrangler D1 migrations. Use one execution strategy to avoid applying them again with another tool.

Record versioned amounts at creation and on every total change (`OrderTotalHistory`). Audit payments and reconciliation. Initial reports group current snapshots by date. They cannot reconstruct past cash flows or balances at a cutoff. Preserve paidAmount when totals change and audit exceptional financial changes. For future inventory, capacity, or complex operations, reassess D1, Durable Objects for coordination, or external PostgreSQL with Hyperdrive. Defer that complexity. R2 and D1 lack a shared transaction. Compensate for upload failures and clean up orphans.

## 5. Cloudflare and environments

| Resource | MVP | Scope |
|---|---|---|
| Workers Static Assets — storefront | Existing, integration deferred | One Worker per instance |
| Workers Static Assets — manager | Yes | One Worker per instance |
| Workers — API | Yes | One Worker per instance |
| D1 | Yes | Dedicated database |
| R2 | Yes | Dedicated bucket |
| DNS/Custom Domains/HTTPS | Yes | Dedicated zone and domains |
| Secrets | Yes | Per Worker and instance, never in the frontend |
| Observability | Yes | Structured logs and metrics per instance |
| Rate limiting/WAF | Yes, subject to plan | Protect APIs, login, and uploads |
| Cron | As needed | Cleanup and scheduled tasks |
| Queues / Durable Objects | Future | Background jobs and real-time features once justified |

Example domains include `orientfood.com.py`, `admin.orientfood.com.py`, and `api.orientfood.com.py`. Cloudflare Custom Domains requires a zone accessible to the appropriate account. Confirm DNS, transfers, and registrar details before provisioning. Follow API.md for authentication and cookies across subdomains. All D1/R2 bindings must point to resources for that instance and environment. Disable unnecessary public workers.dev endpoints. Keep Cloudflare administrative credentials out of the backend runtime.

Isolate local Wrangler environments from production databases. Give staging separate resources and each customer a dedicated production environment. Create two fictional instances from the start. CI validation is credential-free. Verify the expected account ID, database ID, bucket, and domain before changes. Name prefixes alone are insufficient. Customers should preferably own their domains. Costs depend on plans, resources, and usage and are outside this document.

### 5.1. Temporary MVP exception (INF-01.3)

Use one Cloudflare administration account during the MVP. The architecture and site owners approved temporary use of the existing public site zone for the first staging installation on 2026-12-30, subject to the [isolation gate](../../orient-system-be/documents/staging.md#isolation-gate). Review by **2027-01-29 00:00 UTC**, or earlier on an incident, privilege change, new client or production rollout. Suspend use of the exception at the deadline unless explicitly renewed. Keep the exact target, owner approval and baseline in the private installation record.

Only the administrative boundary and this staging DNS zone are shared. Every client and environment keeps independent Workers, hostnames, databases, bindings, secrets, settings, storage and data. Keep account and zone configurable per installation. Account-wide grants, shared quotas and billing can affect unrelated workloads. Zone changes and parent-domain cookies can affect the public site. Require independent review, minimum privileges, an unchanged public baseline and the staging-only rollback described in the runbook.

Move staging to a dedicated zone when available. Separate accounts if permissions or limits cannot be isolated adequately. Prepare Access before connections, verify new resource IDs, regenerate the private manifest and origins, rotate credentials, validate cookies and protection, and cut over staging only. Retire old staging mappings after verification. A future domain or brand decision does not change the project name.

## 6. Provisioning and configuration

![Instance provisioning](assets/provisioning.svg)

Keep installation manifests private and outside this public repository. The following example illustrates planned infrastructure. Catalog and order data stay outside the manifest.

```json
{
  "instanceId": "orient-food",
  "environment": "production",
  "cloudflareAccountRef": "primary",
  "domains": {
    "storefront": "orientfood.com.py",
    "manager": "admin.orientfood.com.py",
    "api": "api.orientfood.com.py"
  },
  "resources": {
    "storefrontWorker": "orient-food-web",
    "managerWorker": "orient-food-manager",
    "apiWorker": "orient-food-api",
    "database": "orient-food-db",
    "bucket": "orient-food-storage"
  },
  "releases": { "storefront": "v1.0.0", "management": "v1.0.0" }
}
```

Automation generates and validates actual resource identifiers. Protect the mapping. Keep `instanceId` operational and out of business tables. The management repository coordinates provisioning and triggers the website pipeline with a minimal manifest or artifact using narrowly scoped authorization. Avoid broad cross-repository credentials. Keep tokens out of manifests and generated files. Restaurant settings and future flags reside in D1. Deployments preserve them. Store per-instance secrets in Cloudflare and CI secret stores as appropriate.

The [staging runbook](../../orient-system-be/documents/staging.md) defines the current private Wrangler manifest, independently pinned resource identifiers and explicit commands. Provisioning and approvals remain manual. From the Backend directory, `pnpm staging dry-run --instance example --env staging` checks both packages without remote changes. The staging wrapper cannot target local or production environments.

## 7. CI/CD, versions, and recovery

![Release workflow](assets/releases.svg)

Pull requests target `develop` by default. Only `develop` may merge into `main`. Both branches require pull requests, block deletion and force pushes, and require successful backend, Manager and staging checks. Each workflow cancels superseded runs for the same pull request.

The backend workflow runs frozen installation, linting, formatting, type checks, unit, integration and contract tests with [coverage](../../orient-system-be/documents/testing.md), OpenAPI generation and a Worker bundle dry run on every pull request. It has read-only repository access and no deployment step. A separate read-only workflow validates staging templates, SPA delivery and both bundles.

Production release automation remains planned. Protect the branch and produce immutable release artifacts. Deploy to staging, run smoke and E2E tests, pilot at Orient Food, then roll out gradually per instance. Version repositories independently and record a compatible pair in the manifest. Use additive changes and expand/contract migrations. Apply migrations per database with version tracking, never during requests. Check capacity and cost before rollout. Isolate customer failures to avoid unintended disruption to others. Pause rollout on failures.

Rolling back a Worker leaves schemas and data unchanged. Prefer forward fixes for destructive migrations, back up before critical changes, and test restoration. Use D1 Time Travel within plan limits, periodic exports to segregated backup storage, R2 and manifest backups, encryption, and access controls. Agree on RPO, RTO, and retention with each customer. Avoid availability or retention promises without a contract. Test restores in isolation. During offboarding, export data and files under the contract, transfer the domain, and revoke credentials. Confirm deletion and apply retention requirements.

## 8. Security and observability

- Require TLS, strict CORS, CSRF protection, secure cookies, rate limiting, Zod validation, and parameterized SQL. Delegate password hashing and sessions to a trusted solution. Defer MFA. Limit attempts, sessions, and uploads. Reject extra fields.
- Enforce granular server-side access and least privilege. Protect the last Owner and administrative targets. Exclude employee lists, customer data, and payments from the public API. Keep secrets and tokens in secret stores and out of manifests, catalog databases, and logs.
- Keep R2 private by default. Serve public media through the API only after publication. Use short caches and image invalidation or versioning. Keep secrets out of SPA builds. Apply CSP and protect content and URLs. Test runtime isolation with two instances.
- Structure logs with requestId, operational instanceId, route, status, duration, and redacted errors. Track latency, errors, volume, and costs. Alert on deployment, database, backup, and availability failures. Separate business audits from technical logs. Define privacy and retention policies before production.

## 9. Test strategy and acceptance criteria

| Type | Essential cases |
|---|---|
| Unit | Totals, snapshots, state machine, payment and reconciliation, editing, reopening, backdating, RBAC and flags when delivered, hours, and overnight boundaries |
| Integration (Workers/D1/R2) | Migrations, foreign keys, atomicity, version conflicts, duplicates, uploads, cleanup, and concurrent last Owner protection in the access phase |
| Contract | Zod/OpenAPI, public DTOs without private fields, error codes, and website and Manager compatibility |
| Security | Role × permission × flag × target matrix, IDOR, CSRF, CORS, privilege escalation, and mass assignment |
| E2E | CRUD, active orders, editing after preparation, payment, discrepancies, reopening, and backdating. During the access phase, Owner enables a flag and User attempts a prohibited action. Test the website after integration |
| Deployment and recovery | Two instances, correct bindings, smoke tests, migrations, rollback, and restore |

Use fictional staging fixtures and a controlled clock. Test concurrent requests with the same version or idempotency key and concurrent payment operations. Simulate intermediate failures and verify that rejected mutations leave no history. Test holidays, overnight hours, time zones, responsive layouts, keyboard navigation, and loading, empty, and error states.

## 10. Future extensions (deferred)

Keep Orders independent of WhatsApp and AI. A future authenticated webhook adapter will call the same creation and confirmation use cases with idempotency, system identity, and explicit autonomy policies. Add conversation, message, and AI configuration modules and entities when specified. Never let AI determine authoritative prices. Future requirements include asynchronous queues, event signing and deduplication, human handoff, cost limits, and retention. A shared Meta application may require a per-number webhook router even with single-tenant backends. Evaluate separately and defer that service.

A future Control Plane will manage versions, customers, resources, costs, and subscriptions in its own database. Keep orders out of it and keep it off the critical path. Scripts and manifests suffice initially. Defer queues, microservices, event sourcing, and a central platform until the need is established.

## 11. Roadmap and open technical issues

1. Access is implemented and exercised on local workerd and emulated D1. Validate remote bindings, real-domain cookies, hashing costs, recovery, audit rollback and scheduled cleanup before exposure.
2. Build catalog and hours, then manual orders, payments and reports in increments. Validate new D1 concurrency and financial correction rules independently.
3. Defer full access management, permissions and flags. Integrate websites only after confirming contracts and domains.
4. Confirm provisioning, backups, privacy, a second remote instance and commercial operations.

Detailed permissions, financial discrepancies, default payment deadlines and paid cancellations remain open. Defer MFA and email provider selection.

## 12. Official technical references

- [Cloudflare Workers — Static Assets](https://developers.cloudflare.com/workers/static-assets/)
- [Wrangler — configuration](https://developers.cloudflare.com/workers/wrangler/configuration/) and [environments](https://developers.cloudflare.com/workers/wrangler/environments/)
- [Cloudflare — bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/)
- [D1 — Database API and batch](https://developers.cloudflare.com/d1/worker-api/d1-database/) and [SQL statements](https://developers.cloudflare.com/d1/sql-api/sql-statements/)
- [D1 — Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) and [limits](https://developers.cloudflare.com/d1/platform/limits/)
- [R2 — Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/)
- [Hono — Cloudflare Workers](https://hono.dev/docs/getting-started/cloudflare-workers) and [Zod OpenAPI](https://hono.dev/examples/zod-openapi)
- [Drizzle — D1](https://orm.drizzle.team/docs/sqlite/connect-cloudflare-d1) and [migrations](https://orm.drizzle.team/docs/migrations)

- [Better Auth — Session management](https://better-auth.com/docs/concepts/session-management), [Options](https://better-auth.com/docs/reference/options), [Email & Password](https://better-auth.com/docs/authentication/email-password)
- [Resend — pricing](https://resend.com/pricing) (reviewed December 22, 2026 as a future option, limits subject to change).

These documents are references. Confirm final versions, compatibility, and costs before implementation.

## Post-staging planning note

The [post-staging roadmap](../Post-Staging-Roadmap.md) records planned Catalog phases, [release identification](../Release-Identification.md) and [platform owner provisioning](../../orient-system-be/specifications/access/Platform-Owner-Provisioning.md). These are future work; preserve existing independent builds, current role policies, manual deployment safeguards and private per-installation resources until an approved implementation changes them.
