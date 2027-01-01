# FE-04.1 — Catalog UX refinements

The approved implementation on `feature-products/fe-04.1` is active through final acceptance. This contract replaces the earlier FE-04 interaction and release rules where they differ. See the [phase scope](phases/FE-04.1-Catalog-UX-Refinements.md) and [verification record](Testing-FE-04.1.md). The [Manager guides](../../documents/README.md) own the reusable decisions.

## UX-01 — Remote search

Apply the latest valid, changed, trimmed category name after 500 ms. Clear immediately. Reset to page 1 with the applied search and preserve page size. Hide results for a different input. Invalid search cannot broaden the query. Preserve the [literal request and key](../../documents/state-management.md#resource-keys-and-dependencies) and ignore obsolete responses.

## UX-02 — Form validation and effective changes

Create starts blank and error-free. Reveal field errors on change, blur or attempted submission. Validate again at submission, including Enter and direct form submission. Focus the first invalid field. Require valid input for Create and a valid effective change from the verified baseline for Save. Compare trimmed name and trimmed nullable description. Reverting or adding only outer whitespace disables Save. Case and accent changes count. Duplicate-name rejection preserves the draft and identifies the name field. The server decides uniqueness.

### BE-04 text compatibility

Apply the [category text contract](../../documents/architecture.md#category-http-boundary) to inputs, requests and decoded category fields. Reject unpaired surrogates. Preserve Japanese text, combining marks, emoji and valid supplementary pairs. The trimmed limits in UTF-16 units are 100 for single-line names and 1,000 for multiline descriptions and category searches. Blank descriptions become null. A malformed success document on a write enters uncertainty.

## UX-03 — Confirmed writes and the editor

POST selects the new ID from the decoded response. PATCH retains the correlated target ID. Replace the old form in the same native editor when mounted, even for a second save of the same record. Use [authoritative detail](../../documents/state-management.md#session-scoped-refresh) to initialize a new draft and version. Save starts disabled. The list keeps its filter, size and valid page. DELETE closes the editor and returns to the list.

Confirmation includes successful same-key replay. Historical fields cannot initialize the editor. A failed follow-up GET leaves the write confirmed. Show read-specific feedback and retry only the affected GET when recoverable. Withhold a new draft until detail verifies. A trusted missing result refreshes the list when eligible and prevents unsafe edits.

### MEDIUM-01 — Floating success Toast

Use the [floating Toast contract](../../documents/design-system/README.md#floating-success-toast) for all three writes. The notification floats above the native editor backdrop at the original bottom-right viewport position. It occupies no form space. Wait for loading to clear. Keep one accessible success status, keyboard dismissal and 4,500 ms of uncovered time. A newer confirmation or loader takes priority without restarting the notification. Never show success for rejection or unresolved delivery.

### MEDIUM-02 — Verified delete confirmation

Use the [persisted target and live admission checks](../../documents/blocking-operations.md#delete-confirmation). Opening confirmation performs no write or extra detail read. Explain that products remain active without the category. Keep the draft on cancel. Withdraw Delete when detail loses verification. Retry a recoverable detail failure within the confirmation. The same ID and original version must verify again. A refused submission leaves confirmation open. An admitted DELETE closes confirmation and invalidates its callbacks.

## UX-06 — Conflicts, uncertainty and repair

Apply the [category outcomes](../../documents/blocking-operations.md#category-outcomes) to every submit path.

- **Definitive stale data.** Preserve the draft and version. Show “Los datos están desactualizados, recarga la pagina” in the editor and above the table. Keep the warning and write restriction after closing. A deliberate reload with fresh authorized reads allows a new edit. There is no review modal, version adoption or automatic reload.
- **Unknown write.** Offer explicit same-key retry while eligible. When replay ends without confirmation, keep the uncertainty warning and block new writes for the surviving workflow. Allow inspection. A matching or absent record, changed version, acknowledgment or successful GET cannot settle the original outcome. Recovery is memory-only. Check possible effects after departure or reload before considering a distinct action.
- **Confirmed local failure.** Only a known success with a failed local transition permits explicit GET-only repair. Require current evidence for the original action and scope. A failed or obsolete verification keeps the restriction. Successful repair finishes the transition once.

## UX-07 — Read-only details

Verified owners and admins normally see Pencil. A user sees Eye and opens a fresh authorized view with name, description and product count. There is no form, footer action or internal metadata. Close and Escape dismiss the view. Use the same inspection path when changes are blocked. The backend continues to enforce permissions.

## UX-08 and UX-09 — Table and page size

Below 48 rem, the page owns vertical scrolling and the [table](../../documents/design-system/README.md#disclosure-and-tables) contains horizontal overflow. Keep desktop height limits and sticky headers. The [page-size Select](../../documents/design-system/README.md#pagination) keeps its 76 px trigger and uses a 96 px popup before viewport clamping. Keep 10, 25 and 50 on one line with their check icon. Preserve keyboard selection, focus and other Select variants.

## UX-10 — Visible business requests

[Catalog owns one blocking sequence](../../documents/blocking-operations.md#feature-owned-blocking) across visible list and detail fetches, writes, handoff, required refreshes, page correction and confirmed repair. Finishing the mutation releases its transport. The same LoadingModal stays open through all continuing visible work. The list, debounce, editor transition and detail view no longer render inline progress. Keep offline, empty, warning and retry states.

Typing, debounce, invalid input, idle or paused queries, unrelated requests, hidden results and Auth checks alone leave Catalog loading closed. A resumed visible request blocks again. Timeouts and cancellation release the affected wait. Preserve any remaining work and the appropriate read, recovery or repair controls.

[Products and Menu](../../documents/architecture.md#catalog-workflow) should reuse these interaction boundaries when their integrations ship. Their own endpoint contracts determine write eligibility and affected resources.
