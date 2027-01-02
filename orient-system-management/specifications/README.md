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

[FE-06 — Menu Management](catalog/phases/FE-06-Menu-Management.md) is active after BE-06 and PR #22. Read [menu interaction requirements](catalog/Menu-Management.md), [ordering and capacity feedback](catalog/Menu-Ordering.md) and [acceptance](catalog/Testing-FE-06.md). Use the permanent Manager guides and the [implemented menu API](../../orient-system-be/documents/API-Contract.md#menu). FE-04.1 and FE-05 interactions remain binding. Use the latest approved Figma and V14 reference described in the phase.

## Planned Specifications

FE-07 is the integration and quality review. See the [roadmap](../../specifications/Post-Staging-Roadmap.md). Release identification, platform owner provisioning and remote qualification remain separate work. Preserve [historical FE-05 context](https://github.com/tatsunorijp/orient-system/tree/a7ab60d043bcea6b927c3333ec272426e94e33ee/orient-system-management/specifications/catalog) in Git, not as active implementation material.
