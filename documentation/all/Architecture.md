# Restaurant Management System — Architecture

**Version 0.4** · Proposed architecture · [Product](Product.md) · [Models](Models.md) · [API](API.md)

## 1. Core decisions

Use a single-tenant architecture with one instance per customer, a common management codebase, and a website repository per customer. The pilot uses two repositories. Each instance has its own domain, dedicated Cloudflare resources, and relational database. Build the backend as a modular monolith with versioned REST. Each website has its own design and code. Avoid customer forks of the management system. The MVP excludes WhatsApp API and AI dependencies, ProductVariant, and a Payment entity. Deliver incrementally, with full access management in a later phase. Protect all remote administrative environments. Future integrations must reuse use cases and avoid direct table access.

![Cloudflare architecture for one instance](assets/cloudflare.svg)

## 2. Proposed stack

| Area | Tool | Rationale |
|---|---|---|
| Language | TypeScript (strict) | Types, async/await, Workers ecosystem, and one language across web and backend |
| Public website | Independent per customer | Visual integration and stack selection deferred |
| Manager | React + Vite | Responsive SPA and reusable components |
| Manager UI | Tailwind CSS + shadcn/ui | Accessible components and customization |
| Navigation | React Router | Protected client-side administrative routes |
| Remote state | TanStack Query | Caching, invalidation, polling, and error states |
| Backend | Hono on Workers | Web standards runtime, routes, and middleware |
| Validation and contracts | Zod + OpenAPI 3.1 (Hono Zod OpenAPI or equivalent) | Runtime validation and versioned contract |
| Persistence | Drizzle ORM + Drizzle Kit | Typed schema and D1 SQL migration generation |
| Database | Cloudflare D1 | Relational SQLite with an independent binding |
| Media | Cloudflare R2 | Separate bucket per instance |
| Build and dependencies | pnpm + Workspaces in the management repository | Lockfile, internal projects, and shared tooling |
| Deployment | Wrangler + Cloudflare API + GitHub Actions | Reproducible provisioning and CI/CD |
| Tests | Vitest, Workers test environment, and Playwright | Unit, realistic integration, and E2E tests |
| Quality | ESLint, Prettier, tsc | Consistency and static analysis |
| Authentication | Better Auth (later phase) | Email and password login, revocable sessions, D1 compatibility pending testing |

Python is a viable alternative. Future AI API calls do not require it. TypeScript is the proposed choice. Dependency versions remain open. Validate library compatibility with Workers without assuming full Node support. Do not install AI or Meta frameworks or services in this phase.

## 3. Two repositories and their boundaries

![Organization of the two repositories](assets/repositories.svg)

### 3.1. Public website — `OrientFoodSPA` (existing)

Customize each customer's design, branding, logo, cover image, layout, copy, social links, and SEO in their website repository. Exclude mandatory visual templates, page editors, backend-configurable design tokens, and WebsiteSettings. Leave the existing website unchanged in this phase. Build independent websites for other customers. Each project chooses its stack and internal structure. The pilot uses the existing website and the common management repository. Additional customers can increase the total repository count.

The website consumes only documented public endpoints, using an API base URL configured per deployment. Products, prices, availability, and hours can be dynamic. Never access the schema directly, include administrative secrets, or call private endpoints. Use versioned OpenAPI and consumer tests at integration time. The existing WhatsApp link remains independent of Meta integration.

### 3.2. Management, backend, and database — `restaurant-management-system` (proposed)

```text
restaurant-management-system/
├── apps/
│   ├── manager/             # React SPA
│   └── api/                 # Hono Worker, composition root
│       └── src/
│           ├── modules/
│           │   ├── access/
│           │   ├── restaurant/
│           │   ├── catalog/
│           │   ├── hours/
│           │   ├── customers/
│           │   ├── orders/
│           │   ├── payments/      # Order use cases without a separate table
│           │   ├── reporting/
│           │   └── audit/
│           └── shared/      # errors, middleware, clock, ids
├── packages/
│   ├── contracts/           # Zod schemas, DTOs, enums, OpenAPI
│   ├── database/            # Drizzle schema, migrations, adapters
│   └── config/              # Shared tooling
├── infrastructure/
│   ├── cloudflare/          # Wrangler templates
│   ├── scripts/             # provision, migrate, deploy, backup
│   └── instances/           # Private manifests without sensitive data
├── docs/                    # These five files and assets/
├── tests/                   # contract/integration/E2E
├── pnpm-workspace.yaml
└── .github/workflows/
```

The Manager and API share contracts. Keep persistence entities and secrets separate. Publish versioned OpenAPI JSON as a release artifact and pin a version on the website. For contract changes, release a compatible API first and update the website afterward. Run consumer tests in both repositories. A private contracts package can follow if needed. Avoid an extra contracts repository for now. Keep production dumps out of Git.

## 4. Internal backend architecture

![Backend layers](assets/backend-layers.svg)

Organize by module and separate responsibilities as follows.

- **Presentation/HTTP** handles Hono, Zod validation, DTOs, middleware, authentication, and error mapping.
- **Application** owns use cases (CreateOrder, UpdateOrder, ReopenOrder, ChangeAvailability, RecordPayment), action authorization, unit-of-work coordination, and ports.
- **Domain** defines order, pricing, state, hours, and permission rules independently of Hono, Drizzle, and Cloudflare.
- **Infrastructure** implements the interfaces used by the application with D1/Drizzle, R2, an authentication adapter, a clock, UUIDs, and logging.

Direct dependencies toward the domain. The composition root injects implementations through simple factories. Introduce interfaces and classes where they isolate I/O or simplify testing. Modules communicate through use cases and ports. Avoid accessing another module's tables without a contract. Run one backend Worker per customer without a permanent Node server. Test domain and application logic with fakes and an injected clock.

### 4.1. Incremental access with Better Auth and authorization

From the start, use cases receive an adapter-validated `ActorContext` (optional actorId, actorType, and role or permissions when available) and depend on an `AuthorizationPolicy` interface. Reject roles and actors in payloads. Centralize domain rules, including privileged actions on completed orders, reopening, and backdating. Avoid duplicate rules in controllers. Test policies with fictional actors. Defer the full access module, user screens, grants, and flags until after the catalog and orders.

The local environment may inject a test SYSTEM actor. Production must never activate this adapter. If a private remote pilot needs access before the product has login, protect the Manager and administrative API with Cloudflare Access or an equivalent perimeter. Validate identity on the server, map a trusted operator, and restrict access to authorized staff. Do not claim unsupported granularity. Complete authentication, authorization, and security tests before granting staff access outside that perimeter.

Use Better Auth for email and password login with sessions and credentials persisted in each instance's D1 database. Set expiration to 604800 seconds (7 days). The proposed `disableSessionRefresh: true` keeps a fixed deadline. New logins create independent tokens with new deadlines and preserve other devices' sessions. Logout revokes the current server session. Deactivation and reset revoke all sessions. Use host-only HttpOnly/Secure/SameSite=Lax cookies, strict CORS, and Origin/CSRF checks. Keep tokens out of localStorage and avoid cookie caching that permits revoked sessions. Initially exclude public registration, MFA, and email integration. Manual activation and recovery require identity verification, a temporary credential or single-use token, expiration, and auditing. Validate reset and revocation on D1 given its lack of traditional interactive transactions. Delegate hashing and session management to the library.

Authenticate, load the active user and current role and grants, check permission and feature availability, apply the domain rule, then persist and audit. Deny by default. Only the Owner manages flags and grants. Admin cannot promote or manage peers. Reserve editCompleted, reopen, and backdate for Admin and Owner. Never grant them to User. See Functionalities.md. Defer MFA. Transactional email may have a free tier. The December 22, 2026 review recorded Resend Free limits of 3,000 emails per month, 100 per day, and 3 domains. This is a future option with no provider commitment or dependency. See the references below.

### 4.2. D1, concurrency, and consistency

The D1 binding lacks interactive `BEGIN/COMMIT` transactions. `batch()` runs statements in a transaction and rolls back on error. **An UPDATE affecting zero rows does not automatically raise an error.** Grouping a conditional UPDATE with a history INSERT alone is insufficient. Use SQL, constraints, or triggers to abort the entire mutation on a failed precondition, or condition every effect and verify the result. Choose a pattern after a proof of concept. Never read, check, and write without concurrency protection.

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

Isolate local Wrangler environments from production databases. Give staging separate resources and each customer a dedicated production environment. Create two fictional instances from the start. CI uses least-privilege credentials. Verify the expected account ID, database ID, bucket, and domain before changes. Name prefixes alone are insufficient. The initial centralized Cloudflare account proposal requires monitoring shared limits, billing, and administrative risk. Customers should preferably own their domains. Costs depend on plans, resources, and usage and are outside this document.

## 6. Provisioning and configuration

![Instance provisioning](assets/provisioning.svg)

A manifest without sensitive data in the private management repository defines infrastructure. Catalog and order data stay outside the manifest.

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

The following custom scripts are planned and have yet to be implemented.

```bash
pnpm instance:create --client orient-food --env staging
pnpm instance:migrate --client orient-food --env staging
pnpm instance:deploy --client orient-food --env staging
pnpm instance:status --client orient-food --env staging
pnpm instance:backup --client orient-food --env staging
```

Validate the manifest and domain, create or reuse resources idempotently, register bindings, apply migrations, seed missing defaults only, and configure secrets and the private perimeter. Provision the Owner once the access phase ships. Deploy the API, Manager, and website, run smoke tests, and record the version and state. Domains and credentials may require human intervention. Reuse existing resources. Support dry runs and production approval. Start with Wrangler, TypeScript scripts, and the Cloudflare API. Evaluate Terraform or other declarative infrastructure tools later.

## 7. CI/CD, versions, and recovery

![Release workflow](assets/releases.svg)

Run linting, type checks, unit and integration tests, builds, and contract checks on pull requests. Protect the branch and produce immutable release artifacts. Deploy to staging, run smoke and E2E tests, pilot at Orient Food, then roll out gradually per instance. Version repositories independently and record a compatible pair in the manifest. Use additive changes and expand/contract migrations. Apply migrations per database with version tracking, never during requests. Check capacity and cost before rollout. Isolate customer failures to avoid unintended disruption to others. Pause rollout on failures.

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

1. Build the foundation, catalog, and hours in a private environment. Include contracts, use cases, migrations, tests, and an authorization interface from the start.
2. Add manual orders, editing at every active stage, privileged reopening and backdating, simple payments, reports, and auditing. Validate D1 concurrency and financial correction rules.
3. Add Better Auth, a Workers/D1 compatibility proof, manual recovery, users, RBAC, and flags. Test revocation, access control, and last Owner protection. Require security checks before making the administrative Manager available online outside a private perimeter.
4. Analyze OrientFoodSPA and integrate custom websites only when prioritized. Confirm contracts and domains without mandatory visual migration.
5. Confirm provisioning, limits, costs, backups, privacy, a second instance, and commercial operations. Executable OpenAPI and migrations have yet to be generated.

Concurrent sessions and fixed deadlines, detailed permissions, financial discrepancies, default payment deadlines, and handling of paid cancellations are proposals awaiting validation. Defer email provider selection and MFA. This revision changed no code or infrastructure.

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
