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

[Catalog FE-04 — Categories Management](catalog/phases/FE-04-Categories-Management.md) is active through code review. It delivers real BE-03 category reads and keyed CRUD, role-aware Spanish UI, server pagination, resource-scoped invalidation and explicit reconciliation using the approved FE-01/02/03 foundation. The permanent Manager architecture, state-management and blocking-operation guides and the backend Categories API contract remain authoritative. Products, media and menu integration are deferred.[
