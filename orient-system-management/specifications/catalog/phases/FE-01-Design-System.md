# FE-01 — Design System Components

## Objective and baseline

Deliver the reusable UI primitives required by the Catalog, without implementing a Catalog page or connecting to the backend. This is the first frontend step of the incremental Categories delivery (FE-01 → FE-02 → FE-03 → FE-04). Backend models, idempotency and Categories API were implemented in BE-01–03. FE-01 itself does not require a running API.

Reviewed `develop`: `196bcff3bec51655c7fc6ae8b51a8b02b6335378`. Verify the actual current branch/working tree. Start from develop and target develop for the future PR. Main is reserved for promotion from develop. Use the current root and Manager instructions, not old branch recommendations.

## Context to read

- Root `AGENTS.md`, Manager `AGENTS.md` and README (toolchain and verification).
- Manager `documents/design-system/README.md`, `documents/design-system/select.md`, relevant sections of `documents/architecture.md`, `documents/coding-standards.md`, `documents/testing.md`.
- [Component requirements](../Design-System.md) and [verification matrix](../Testing-FE-01.md).
- `src/design-system/index.ts`, `tokens.css`, `components.css`, relevant component files/stories/tests; `src/styles.css`, Storybook preview/theme configuration, `e2e/design-system.spec.ts` and `e2e/select.spec.ts`.
- User-provided local `Orient-System(10).fig` and `Orient-System-Productos-v14.html`. Only inspect nodes/states relevant to the component under development. Do not inspect unrelated backend specifications or obsolete HTML prototypes.

## Source precedence

Confirmed user requirements and existing permanent product/architecture rules take precedence over incidental prototype behavior. Latest Figma is the visual source for bound semantic variables, masters, typography, spacing and active screen instances. Latest V14 HTML supplements component layout, behavior and responsive intent. Current implementation is the compatibility baseline. Do not copy its literal colors if they disagree with Figma/tokens. Do not copy the prototype's localStorage, sample products, search, stock, prices, validation, mock latency or HTML scripts into React. In particular category search is now name-only and image size is 2 MiB, not the prototype's decimal 2 MB. FE-01 implements no business validation or data access.

Inspect both modes and record relevant node names/IDs, variants, dimensions and actual token aliases when possible. A local .fig is not a hosted Figma URL. If available tooling cannot decode it, use user-provided reference or an authorized export and report which values were not verified. Preserve established component styles where evidence is missing. Do not edit Figma or recreate the prototype.

## Work sequence

1. Inventory the existing public design-system API and map each needed primitive to existing code and current Figma. In the reviewed develop branch, Package already exists, Tabs already supports disabled items, and Modal/Alert already use a native dialog. Reuse these. Avoid duplicate components.
2. Add/extend only the approved missing UI primitives from Design-System.md. Keep props small, typed, reusable, and controlled where state belongs to callers. Extend TextField and existing Feedback/Navigation families where appropriate; choose filenames consistent with existing ownership. Keep layout, theme and token usage consistent with current public exports. Do not create speculative variants or generic application frameworks.
3. Add individual component stories with minimal local interactive controls; no Catalog page stories, composite use cases or application mocks as stories. Add colocated tests and real Chromium coverage against the same built Storybook used by the Manager. Verify both themes, responsive layouts and focus.
4. Update permanent design-system guide/component contracts, testing guide, and document index only as needed. Record active phase in `specifications/README.md`. Keep temporary FE-01 specifications until code review. Do not track the raw .fig or HTML prototype or add formatter exclusions for them.
5. Run final verification and report findings, limitations, and readiness for FE-02. Leave feature logic, HTTP, state machine, session integration and routing unchanged.

## Scope boundary

FE-01 owns visual components and native interaction semantics only. The loading dialog receives visibility and copy from its caller, with no timer or async operation state. FE-02 owns orchestration (blocking operations, timeout, reconciliation, cancellation, stale session/response handling and idempotent retry). FE-03 owns protected Catalog navigation and the tabs. FE-04 owns real category list/search/CRUD. FE-05/06 own product/media and menu integration. No mocks in the real application, no fake Catalog routes, no business-specific component logic, no new external dependencies, and no backend changes.

## Definition of done

- The component inventory is verified and justified; existing APIs preserved, missing primitives exported deliberately.
- Light/dark semantic tokens, documented Figma evidence, native accessibility, keyboard/focus behavior and narrow/zoom-equivalent layouts verified.
- Individual Storybook stories, colocated behavior tests and browser tests exist for each new/changed primitive. Existing login/account and component regression tests remain green.
- No unsupported production UI appears, no network or business rules enter design system, and no new dependencies or migrations are added.
- Full Manager quality gate passes. Permanent guidance reflects actual implementation; temporary specifications remain available for review.
- Report actual tests, build outcomes, visual comparisons, unresolved Figma gaps, and readiness for FE-02. Do not claim remote CI ran or passed without verified run evidence.
