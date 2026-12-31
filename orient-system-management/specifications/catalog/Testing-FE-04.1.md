# FE-04.1 — Catalog UX verification

Use the [active UX contract](Catalog-UX-Refinements.md) and [phase entry point](phases/FE-04.1-Catalog-UX-Refinements.md). Existing FE-04 safety and product contracts remain binding except for explicitly replaced interaction rules. Do not treat obsolete review-dialog assertions as requirements to keep the dialog. Replace them with tests that prove the revised behavior and equal or stronger safety. Reuse real QueryClient, Auth, configured API client, existing Operations and DS integration; intercepted HTTP is not evidence of real D1 integration.

## Automated acceptance

| ID | Required evidence |
| --- | --- |
| UX-01 | At 499 ms no search request; at 500 ms exactly the latest valid normalized request. Clear immediately, reset page to 1, no invalid request, no old page/filter response overwriting current data. Preserve page size and cancellation. |
| UX-02 | Pristine empty create shows no errors and Create is disabled. Blur/touched invalid fields show individual errors, correcting clears them; attempted submit validates all invalid fields and focuses first where appropriate. Valid create enabled. Edit pristine disabled; valid effective change enables; trim-only/null-equivalent change or revert disables. Case/accent display changes count. Direct form submission cannot bypass validation, permission, stale state or no-op gate. Duplicate backend name appears on name field, draft retained. |
| UX-UNICODE | Reject lone high/low surrogates in input, search and DTOs (including write response); valid emoji, Japanese characters, composed/decomposed accents, multiline descriptions and UTF-16 boundaries preserved. Malformed input never dispatches. Response errors retain current Operations classification. |
| UX-03A | Confirmed POST obtains ID from strict decoder, refreshes list and reopens Edit for that ID with fresh GET and authoritative fields/version. Confirmed PATCH does the same even for same ID with a new logical draft identity. Save disabled initially, a subsequent valid edit uses fresh version and new key. Exactly one logical write per deliberate action; no second POST. |
| UX-03B | Replayed success may contain historical fields/version; fresh detail wins. Cancel obsolete GET before refetch, no stale initial snapshot, no redundant overlapping requests, no stale callback reopening another editor or session. Preserve filters, page and list correctness, including list failure and page correction. |
| UX-03C | Successful write followed by detail GET failure stays success; show read error and GET-only retry, no editable stale data. Trusted NOT_FOUND after success is handled as missing, not write failure. DELETE success closes; no detail reopen. Rejected writes keep draft and field/inline feedback; ambiguous write uses same-key retry, no success toast until confirmed. |
| UX-03D | One accessible success toast visible above the editor's content in the active native dialog layer; no duplicate live region, no external z-index workaround. Dismiss, expiry, manual closure, keyboard, focus restoration and two successive saves. No flash, two active editors, or focus behind dialog. Preserve LoadingModal and delete confirmation stacking. |
| UX-06A | Definitive VERSION_CONFLICT/CATALOG_CONFLICT/NOT_FOUND, and independently detected changed/missing detail, show exact warning in editor and above table; original draft/version unchanged. No Revisar datos modal, adoption button or automatic retry/reload. Save/Delete and stale confirmation callbacks blocked. Closing editor preserves warning, read-only browsing works, deliberate reload and fresh opening can allow a distinct safe edit after definitive conflict. |
| UX-06B | Timeout then retry retains key/payload/version; cancellation, expiry, conflicting key, rejection following ambiguity and delayed server commit keep uncertain gate. Refresh original resources once on transition; even matching/absent fresh data or closing/reopening cannot release unknown outcome. Distinct warning explains uncertainty. No new mutation, no success toast and no fake rollback proof. Keep genuine owner-retirement behavior documented. |
| UX-06C | Confirmed commitFailed repair stays separate from ambiguity. Verified GET-only repair may complete the known success under the original owner/action/scope; final targeted refresh once, no duplicate resolution/stale callbacks. If insufficient evidence, blocked. Preserve unrelated query caches and session retirement; old data never reaches new generation. |
| UX-07 | Owner/admin see Pencil and existing permitted actions. User sees Eye and accessible label, opens fresh detail in same modal in view mode. Name, description and count visible; no Create/Save/Delete/Cancel footer, fields read-only, X/Escape closes. No direct-submit bypass or write request. View GET failure supports read retry; role change/session loss retires private work. |
| UX-08 | At mobile breakpoint(s), table container has no independent vertical scroll with 10/25/50 rows, long descriptions and pagination reachable by page scrolling. Horizontal scroll stays inside table; action accessible and page has no horizontal overflow. Desktop keeps intended height/sticky header behavior. Both themes and 320px width tested. |
| UX-09 | Selected 10/25/50 renders on one line with check icon at narrow and desktop widths. Popup fits viewport and supports flip/keyboard/selection/focus. Other Select/MultiSelect variants unchanged. Test actual bounding boxes or scroll/line metrics, not screenshot alone; Storybook only for individual component variants. |
| UX-REG | FE-04 authorization, CSRF, query identity, private cache retirement, no auto retry, immutable same-key requests, stale read cancellation, trusted denial, last-page correction, modal focus and layout regressions remain covered. No unrelated feature/code or backend changes. |

Use deterministic timing and controlled GET/write settlements rather than sleep-based races. Verify method, path, original request body, key count, expectedVersion, observer/cache state, and DOM accessibility. Keep workflow above transient editor/tab content; do not key the coordinator by the editor identity. Test both themes, StrictMode where supported, and at least one real-browser regression for the create-to-edit and stale-conflict interaction. Run the existing Manager gate; do not weaken checks.

## Manual local acceptance checklist (operator)

Use an existing local development account or fictional accounts only. Do not use remote staging/production data or credentials. From the repository root, stop any running ./dev server with Ctrl+C and run:

```sh
pnpm --dir orient-system-be db:migrate
./dev
```

The verified package script applies existing migrations with `wrangler d1 migrations apply DB --local`. It applies pending migrations without resetting the database. BE-04 introduced no migrations; an older local installation may still need the existing migrations. To inspect migration status:

```sh
pnpm --dir orient-system-be exec wrangler d1 migrations list DB --local
```

Use `./dev setup` only if local dependencies/HTTPS/browser setup is missing; it also migrates. Use `./dev user` to create a fictional local account if needed. Use `./dev --servers` to open the Manager in your own browser at https://localhost:5173 rather than launching the managed Chromium window. Use `./dev --login` if the supported login launcher is preferred. Keep existing local database and accounts; do not delete .wrangler or run remote migrations.

| Step | Test | Expected result |
| --- | --- | --- |
| 1 | Sign in as owner/admin and open Productos > Categorías. Search slowly, then rapidly change or clear the query. | 500 ms debounce for valid nonempty search, immediate clear, no stale results. Menú and Todos los productos remain disabled. |
| 2 | Open Nueva categoría with an empty name, focus and blur it, type a valid name, clear it again. | No pristine error; touched invalid shows TextField error; Create enabled only with valid fields. |
| 3 | Create a unique fictional category with a description and save. | Success toast visible in editor; transitions to Edit with saved values and Save disabled. List updates when the current filter matches. |
| 4 | Change a field, add/remove a trailing space, revert changes, save and change again. | Only valid effective changes enable Save; after each success, fresh values/version and disabled Save; no duplicate creation or stale-version conflict. |
| 5 | Attempt duplicate normalized category name or other server-rejected input. | Existing editor/draft remains; clear field/inline error; no success toast or reopen. |
| 6 | Open same category in two independently authenticated browser contexts. Save in one; return to the other and attempt edit or trigger detail refetch. | Stale warning in editor and above table. Save/Delete blocked, no review modal/adopt action. X closes; warning persists. Manually reload after confirmed definitive conflict, reopen and verify new data. |
| 7 | Delete a disposable category. | Confirmation remains; successful delete closes editor, toast and list refresh; associated products are not deleted. |
| 8 | Sign in as user. Click Eye on a category. | Read-only detail, count, no footer actions; X/Escape closes. No create or edit/delete actions. |
| 9 | Use phone or mobile DevTools (320px and typical phone width) with several rows and long descriptions, and switch page sizes. | Single vertical page scroll; contained horizontal table scroll; pagination reachable. Selected 10, 25 and 50 appear on one line with check icon. |
| 10 | Repeat relevant UI checks in light/dark themes, use keyboard and close controls. | Correct contrast, focus, accessible dialog behavior and visible success toast. |
| 11 | If safe with disposable local data, simulate a failed read or uncertain response using the existing test tooling rather than forcing a real write failure on a shared database. | Known write success stays success; retry reads only. Unknown outcome retains same-key retry while eligible and blocks further writes after cancellation. Do not repeat uncertain writes with a new key. |

Record pass/fail/not run and exact commit. Automated tests, local smoke, manual mobile acceptance and remote staging qualification are separate evidence. Do not claim a scenario passed if blocked. Remaining technical staging checks from the first deployment remain pending.
