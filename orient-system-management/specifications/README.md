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

None. FE-04 and FE-04.1 are merged. Their temporary category specifications have been retired after preserving the implemented contracts in the permanent [architecture](../documents/architecture.md#catalog), [state management](../documents/state-management.md), [blocking operations](../documents/blocking-operations.md), [Design System](../documents/design-system/README.md) and [testing](../documents/testing.md#catalog-categories) guides and regression tests. The [historical context](https://github.com/tatsunorijp/orient-system/tree/a6eba8f61dae5ea3bb9a56dffa5a82dbc722441e/orient-system-management/specifications/catalog) remains available at the completed baseline.

## Planned Specifications

BE-05 is the next backend phase. FE-05 Products Management will receive its own context after BE-05 review. Reuse the accepted Catalog workflow, loading, notification, form, read-only and session isolation conventions. See the [post-staging roadmap](../../specifications/Post-Staging-Roadmap.md). Release identification, platform owner provisioning and remaining remote qualification remain separate work.
