# FE-04.1 — Catalog UX refinements

Status: pending implementation, after FE-04 staging feedback. Target before FE-05; do not delay BE-04 or BE-05. Current behavior remains documented in the permanent Manager guides. Apply the accepted interaction rules to Categories first and reuse them in Products when its integration ships. Keep the existing design system, feature boundaries, private cache, keyed Operations coordinator and Spanish UI.

## UX-01 — Remote search debounce

Increase valid remote name-search debounce from 300 to 500 ms. Clearing remains immediate. Preserve atomic reset to page 1, normalization, cancellation of old requests and invalid-input handling. Use the same timing convention for Products when implemented. Extract a shared hook only if actual repetition warrants it.

## UX-02 — Form validation and effective changes

Accepted: reveal field-level errors after interaction (blur/touched) or an attempted form submission, rather than immediately on opening a pristine form. A disabled submit button cannot itself trigger validation; retain validation at the actual submit boundary, including keyboard/programmatic paths. Use existing TextField/TextArea errors and focus the first invalid field where appropriate.

Recommended button policy: Create requires valid input. Edit requires valid input and at least one effective change relative to the verified original baseline. Derive validity and dirty state, using the same canonicalization as the actual write payload (trimmed category name, nullable trimmed description; field-specific rules for products). Reverting changes disables Save again. Do not erase meaningful case or accent changes just because uniqueness uses a normalized key. Block writes during pending operations, stale/unavailable detail, unresolved uncertainty or loss of authorization. Preserve draft on rejection. Server validation and uniqueness remain authoritative. Do not introduce a form library solely for this change.

## UX-03 — Post-success editor lifecycle

The latest operator proposal is to close the create or edit form after confirmed success, then reopen the saved record in edit mode. Recommended implementation: reuse the existing fresh-detail entry path and reset/remount the editor content with a new logical editor identity. Prefer a seamless transition in the existing native dialog shell when possible, rather than visibly closing and reopening the top-layer dialog; if actual close/reopen is required, preserve focus and prevent flash/double-open. This is a proposed interaction awaiting confirmation, not an implemented rule.

- Use the validated POST response only to identify the new record; PATCH must retain its original correlated ID. Change the feature write callback to receive the decoded DTO if required. A historical idempotent replay response is not authoritative current detail.
- On confirmed create or update, retire the old draft and load the saved record in edit mode with a fresh GET under the originating scope. Cancel obsolete detail reads and coordinate with the existing resource invalidation to avoid redundant overlapping fetches or cached pre-write snapshots.
- Reinitialize the form baseline, visible values and expectedVersion from a successful current detail. Save is disabled until a valid effective change. No automatic second POST or PATCH. Preserve table filters and valid page. Close manually; confirmed DELETE still closes and returns to the list.
- If the reopened detail read fails, keep the write confirmed, show a read-specific error and GET-only retry. Do not reopen a record in another session, auto-resend a write, or present an editable stale snapshot.
- Definitive write rejection retains the original draft and existing localized field/inline feedback. Ambiguous delivery retains same-key recovery. Only confirmed writes trigger the success transition and success toast.
- Keep Toast visible in the active editor (native dialog top layer). Reuse the existing Toast component and accessible status semantics. Render in the active dialog layer or an appropriate native top-layer arrangement; increasing z-index outside the dialog is insufficient. Preserve keyboard focus, dismissal and theme. Do not create a second simultaneous toast or replace the dialog system.

## UX-06 — Simplify conflict and uncertainty presentation

Remove the Catalog-specific Revisar datos modal, button and manual version-adoption UI, as requested, once a safe replacement has been reviewed. For an obsolete editor show the existing warning style, color and icon with the exact requested copy: "Los datos están desactualizados, recarga la pagina". Show the same warning above the list when the workflow is affected, including after closing the editor. Keep X/close available and block unsafe Save/Delete. Do not automatically replace the draft's expectedVersion or overwrite unsaved input. For a definitive first-attempt conflict, an explicit refresh/reload and reopening with fresh verified data can start a distinct action.

Removing a dialog is not permission to remove Operations' idempotency, session checks, immutable replay or unresolved-outcome protection. An ambiguous write may commit after a GET or page reload. Keep same-key retry while eligible and targeted refresh on cancellation/expiry. A successful GET or absent record cannot settle the previous write. The current memory-only limitation on true workflow abandonment/reload remains. Before deleting CategoryReview and its evidence code, specify and test a safe replacement for uncertain create/update/delete and confirmed local repair. If no safe release condition exists, keep writes blocked within the surviving workflow; do not silently unlock or present a reload as proof of rollback. Preserve a distinct explanation for unknown delivery where necessary. No new backend status endpoint or durable recovery is authorized here. The exact non-modal reconciliation UX remains a decision to resolve in FE-04.1.

## UX-07 — Read-only details

For role user, show Eye instead of Pencil on each Category and future Product row. Open the same detail presentation in view mode, using a fresh authorized GET. Show all fields the role is already authorized to read; no new private data exposure. Use read-only fields, no Create/Save/Delete/Cancel footer buttons, and the existing X to dismiss (keep accessible Escape). No mutation admission from the view mode, even via direct form submission. Separate permission to inspect from permission to write, without changing backend authorization. Reuse create/edit/view presentation where practical; avoid duplicate forms and speculative generic editors.

## UX-08 — Single vertical scroll on mobile

Remove the Catalog table's viewport-based vertical max-height on narrow screens so the page owns vertical scrolling. Keep horizontal overflow contained in the table region and preserve reachable row actions, pagination, keyboard accessibility and existing desktop behavior. Check long descriptions and up to 50 rows in both themes. Avoid a global overflow change if a scoped layout rule suffices.

## UX-09 — Page-size Select

The selected option must show 10, 25 or 50 on one line with its check icon. The existing Select popup uses the trigger width. Ensure sufficient width for text, gap, check icon and padding using tokens; keep number labels on one line and the icon from shrinking. Prefer a small Pagination/Select adjustment rather than redesigning Select. Verify viewport clamping, both themes, narrow mobile, keyboard selection and focus. Preserve other Select instances and the approved Figma baseline; document any justified geometry adjustment.

## Acceptance and implementation boundaries

- Verify 499/500 ms search timing, immediate clear and obsolete-response protection.
- Test pristine, touched invalid, cleared required field, normalized no-op, changed valid draft, revert, direct submit and busy/stale/read-only admission.
- Once UX-03 is confirmed, test successful POST and PATCH, fresh detail/version, repeated intentional edits, replay with historical response, read failure/retry, rejected and uncertain outcomes, session retirement and focus/toast visibility. Verify one write per action and no stale cache overwrite.
- Test definitive conflict notice in editor and above list, close/reload behavior, no stale-version submission, and the chosen replacement for ambiguous outcomes before removing review code. Preserve prior recovery and session regressions; replace obsolete UI assertions with equivalent safety assertions.
- Test user detail view and direct API denial; verify view-only actions never trigger writes.
- Test mobile single vertical scroll, horizontal overflow and Select at 320 px and representative larger widths, both themes and keyboard interaction.
- Update Storybook only for individual component changes. Run the existing Manager gate (pnpm check, build, build:storybook, test:e2e), and targeted real local Backend/D1 smoke where available. Record actual evidence and limitations. Preserve existing BE contracts, idempotency, cache isolation and quality gates.

After implementation and review, update state-management.md, blocking-operations.md, design-system/README.md, testing.md and relevant product references with actual behavior. No AGENTS changes, new dependency, backend feature, remote deployment or unrelated refactor is part of FE-04.1.
