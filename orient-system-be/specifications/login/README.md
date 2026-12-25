# Orient System — Login and users

**Version 0.3** · Access is implemented and tested locally with workerd and emulated D1. Remote validation remains open.

## Objective

Deliver Manager authentication, persistent sessions, user identity, and basic profile editing first. Prepare for full user management, granular authorization, and feature flags in later increments.

## Documents

| File                                                   | Contents                                                   |
| ------------------------------------------------------ | ---------------------------------------------------------- |
| [01-Requirements.md](01-Requirements.md)               | Requirements, workflows, and scope                         |
| [02-User-Model.md](02-User-Model.md)                   | User model, credentials, sessions, and initial Owner       |
| [03-API.md](03-API.md)                                 | HTTP contracts and errors                                  |
| [04-Architecture.md](04-Architecture.md)               | Stack, structure, security, and incremental implementation |
| [05-Acceptance-Criteria.md](05-Acceptance-Criteria.md) | Acceptance criteria and open decisions                     |

## Sources and precedence

This revision draws on the five general v0.4 documents supplied on December 23, 2026 ([Product](../../../specifications/all/Product.md), [Functionalities](../../../specifications/all/Functionalities.md), [Models](../../../specifications/all/Models.md), [API](../../../specifications/all/API.md), and [Architecture](../../../specifications/all/Architecture.md)), the six earlier login documents, the `edit:` annotations, and additional decisions by the project lead.

Explicit project decisions and current feature requirements take precedence over earlier proposals. See the [backend guide](../../README.md) for local setup and verification, and [architecture decisions](../../documents/README.md) for rationale.

- **Confirmed** means an explicit decision or a requirement from the general documents that still applies.
- **Proposed** marks a new detail awaiting review by the project lead.
- **Pending** marks an issue that needs confirmation or technical validation.

## Scope and limits

Start with the backend. The Manager decodes both session envelopes. This increment excludes the login UI, public registration, a full user dashboard, grants, flags, MFA, and automated email. It includes administrative editing of names, roles, and account status, creation and recovery scripts, lockout after 10 failures, and session revocation. Owner and Admin have identical permissions. In the future, only the Owner will be able to enable or disable features. These decisions supersede the role restrictions in the general v0.4 documentation. The server generates IDs, technical links, timestamps, and security controls. These fields are read-only. Email is immutable.

Manual recovery, including unlocking the last Owner, must be a protected operation with no public route. Never include real passwords in this documentation. The initial Owner's personal data is for local or private provisioning only. Do not publish the seed file containing those details in a public repository.

## Revision 0.3

The minimum password length is six characters. The phrase “six digits” refers to length and does not require a numeric password. Ten consecutive incorrect passwords trigger a persistent account lock with no timed unlock. Files 01–05 explain the counter, lock reason, last Owner protection, and CLI commands. See [verification coverage](05-Acceptance-Criteria.md#local-verification-map) for the implementation status.
