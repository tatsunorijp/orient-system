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

[FE-04.1 — Catalog UX refinements](catalog/phases/FE-04.1-Catalog-UX-Refinements.md) is active after merged BE-04 and before BE-05. Read [UX requirements](catalog/Catalog-UX-Refinements.md) and [automated/manual verification](catalog/Testing-FE-04.1.md). The FE-04 Categories implementation remains the baseline; the active FE-04.1 specification supersedes only the explicitly changed interaction rules. Preserve unrelated behavior and safety. Retain the earlier [FE-04 phase context](catalog/phases/FE-04-Categories-Management.md) until its normal cleanup verifies remaining requirements in permanent docs and tests.

## Planned Specifications

See the [post-staging roadmap](../../specifications/Post-Staging-Roadmap.md). BE-05 and FE-05 remain separate tasks; release identification and owner provisioning are deferred. Do not implement unrelated planned changes.
