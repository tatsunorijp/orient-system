# Manager Implementation Context

This directory contains temporary implementation specifications for active Manager features.

## Context Rules

- Read only the specifications relevant to the current implementation task.
- Do not inspect unrelated features or backend implementation context unless an explicit dependency requires it.
- Add feature-specific requirements, phase instructions, design references, and acceptance criteria only when needed.
- Use the latest approved Figma and HTML prototypes.
- Do not retain obsolete prototypes, historical design audits, or superseded implementation plans in this directory.
- Treat specifications as implementation context, not as authorization to begin unrelated work.

## Permanent Documentation

Use the [Manager documentation](../documents/README.md) for established architecture, coding standards, testing conventions, state management, and permanent decisions.

For visual implementation, consult the [Design System guide](../documents/design-system/README.md).

Follow the [Manager AGENTS.md](../AGENTS.md) and repository instructions.

## Specification Lifecycle

1. Add the required context before starting a feature or implementation phase.
2. Implement and validate the approved scope.
3. Review the implementation and resolve outstanding issues.
4. Transfer relevant permanent decisions into the appropriate documents and tests.
5. Remove temporary specifications and design references when they are no longer needed.

Historical references may be recovered from Git history or provided again when necessary.

## Active Specifications

None. FE-05 Products Management is merged (PR #20). Its temporary implementation and acceptance specifications are retired. The [historical FE-05 context](https://github.com/tatsunorijp/orient-system/tree/a7ab60d043bcea6b927c3333ec272426e94e33ee/orient-system-management/specifications/catalog) remains available in Git. Use the permanent [architecture](../documents/architecture.md#catalog), [state management](../documents/state-management.md), [blocking operations](../documents/blocking-operations.md), [Design System](../documents/design-system/README.md) and [testing](../documents/testing.md#local-product-acceptance) guides and the actual production tests. The [Backend API contract](../../orient-system-be/documents/API-Contract.md) describes Products and Media. Keep Menu disabled in the Manager until FE-06.

## Planned Specifications

BE-06 is the active backend phase. FE-06 Menu Management will receive a separate implementation context after BE-06 review. Reuse the accepted Catalog interactions and session-scoped operation and invalidation model. See the [post-staging roadmap](../../specifications/Post-Staging-Roadmap.md). Release identification, platform owner provisioning and remote qualification remain separate work.
