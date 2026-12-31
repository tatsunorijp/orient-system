# Restaurant Management System — Product

**Version 0.4** · December 22, 2026 · Incremental specification · First customer: Orient Food

This document defines the product. [Functionalities](Functionalities.md), [Models](Models.md), [API](API.md), and [Architecture](Architecture.md) detail the requirements. The specification describes planned work.

## 1. Vision and goals

The system helps restaurants manage their catalog, availability, business hours, orders, finances, and eventually user access. Orient Food is the pilot customer. The commercial product is the common management system. Each customer gets a custom public website. Deliver usable features incrementally and defer infrastructure and modules until they are needed.

## 2. Single-tenant deployment

![Independent instances](assets/instances.svg)

Each customer has a separate Cloudflare instance with its own website, Manager, API Worker, D1 database, R2 bucket, domain, HTTPS, settings, and secrets. Initially, each instance serves one physical restaurant. There is no Tenant, tenantId, organization selector, or shared database. The proposed centralized Cloudflare account simplifies operations but does not provide complete administrative isolation. Keep local, staging, and production environments separate. Customers should preferably own their domains. Example names and domains are illustrative.

## 3. Two repositories for the first customer

| Repository | Responsibility |
|---|---|
| `OrientFoodSPA` (existing) | Custom website with its own design, layout, branding, logo, corporate imagery, copy, and features. |
| `Orient-system` | Manager, REST backend, contracts, D1 schema and migrations, tests, documentation, and infrastructure automation. |

The second repository contains the common product. Do not fork it per customer. Each future customer can have a separate website repository, so each deployment involves two repositories, the customer's website and the common system. This arrangement allows independent deployments. The website uses only public API contracts and has no access to tables or credentials. Cloudflare hosts the database. Keep real data out of Git. This phase excludes mandatory visual templates, a website editor, and migration of OrientFoodSPA. The logo and branding remain static on the website. The backend supplies dynamic data such as products, availability, and hours.

![Repository boundaries](assets/repositories.svg)

## 4. People and workflows

| Person | Goal |
|---|---|
| Visitor | Browse the restaurant's website and place an order through the available workflow. |
| Owner | Manage accounts with the same authority as Admin. Only the Owner will control feature activation. |
| Admin | Manage accounts including peers. Later operations include correcting and reopening completed orders and entering past orders. |
| User | Manage active orders and perform other authorized tasks. Cannot edit completed orders or backdate orders. |
| Platform operator | Provision, update, and recover instances without routine access to business data. |

In the pilot, the customer visits the existing website and sends a WhatsApp message. A staff member enters the order in the Manager. Preparation and delivery or pickup follow, and staff record payment manually. The existing button does not integrate with Meta or AI or automatically register orders.

![Initial order workflow](assets/order-journey.svg)

## 5. Scope and delivery phases

| Phase | Deliverable |
|---|---|
| First backend increment | Better Auth login, fixed seven-day sessions, account editing, lockout and protected operator recovery. |
| 1 — Foundation and catalog | Project setup, schema, product and category CRUD, availability, images, and hours in local or private staging environments. |
| 2 — Operations | Manual order entry, Kanban, history, simple payments, and basic reports in a private pilot. |
| 3 — Extended access | User dashboard, permissions and Owner feature flags. |
| 4 — Expansion | Test a second instance, automate onboarding, and integrate custom websites on request. |
| Future | Direct website orders, WhatsApp Cloud API with AI, MFA, automated email recovery, inventory, add-ons, expenses, and a Control Plane. |

Adjust the sequence to operational needs. Define authorization interfaces and boundaries from the start while deferring extended access management until features are available. Never expose unprotected administrative endpoints. The MVP excludes ProductVariant, partial payments, multiple payment methods per order, and card processing.

![Roadmap](assets/roadmap.svg)

## 6. Success criteria

- Staff can manage the catalog, availability, and hours independently of website integration.
- Orders preserve snapshots. Changes, corrections, and reopenings have a history, recalculated totals, and concurrency controls.
- Editing or canceling a paid order preserves the amount actually collected.
- Once access control is in place, users cannot bypass rules through the API, and revoked sessions stop working.
- Instances are isolated, deployments are reproducible, and recovery has been tested per instance. The pilot Manager is responsive and available in Spanish.

## 7. Decisions and open questions

**Confirmed** items include single tenancy, Cloudflare, a common management system, custom websites, the [backend stack](Architecture.md), Better Auth login, independent sessions and manual recovery, three access levels, special rules for editing, reopening, and backdating orders, products without variants, and simple payments.

**Proposals** include R2, a centralized Cloudflare account, a financial discrepancy policy, and detailed permissions.

**Open questions** include remote validation of Better Auth and D1, payment deadlines, cancellations and refunds, and detailed historical reporting. Website analysis is deferred. No repository changes or actual provisioning took place as part of the original specification.

## Post-staging planning note

See the [post-staging roadmap](../Post-Staging-Roadmap.md) for the next Catalog delivery sequence and pending refinements. The requested future definition of owner as platform owner (not restaurant owner) is tracked in [Platform owner provisioning](../../orient-system-be/specifications/access/Platform-Owner-Provisioning.md). Existing role behavior remains implemented as described above until the access-policy change is reviewed and delivered.
