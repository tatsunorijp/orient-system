# Backend testing and coverage

Run from `orient-system-be` with the pinned pnpm version. CI uses Node 22.22.2. Run `pnpm install --frozen-lockfile` on first setup and when the lockfile or toolchain changes. Reuse compatible installed dependencies. For the measured CI gate run the following once.

```sh
pnpm check:static
pnpm coverage
pnpm --silent openapi
pnpm bundle
```

`pnpm check` combines `pnpm check:static` (Worker and full-project type checks, ESLint and Prettier) and an ordinary Vitest run. For one pass with measurement use `pnpm check:static` followed by `pnpm coverage`. The [Backend checks job](../../.github/workflows/backend.yml) runs that combination on every pull request, generates the API document and dry-runs bundling. A new commit cancels the previous run for that pull request. No deployment credentials are needed.

Both packages exclude `**/*.md` in `.prettierignore`. Review documentation and temporary specifications for accuracy and readability by hand. Markdown formatting alone cannot fail the static gate. Source and configuration formatting, ESLint, TypeScript and test requirements remain in force.

[Vitest configuration](../vitest.config.ts) pins the V8 provider to the Vitest release through the package manifest. Review the console table, open `coverage/index.html` locally for uncovered lines or read `coverage/coverage-summary.json` for machine-readable counts. Aggregate covered and total counts before calculating layer percentages. Do not average file percentages. Reports are ignored by Git.

The measured scope includes production Worker source, module entry points, policy, use cases, adapters, routes, shared code, contracts, role values, Drizzle schema and local, remote and staging operator target validation. Binding-only types, configuration, generated output, migrations and snapshots, test utilities and interactive CLI launchers are outside the denominator. Operator account operations themselves run under Vitest.

V8 measures JavaScript executed inside Vitest's Node processes. The [issuance tests](../tests/issuance.test.ts) run the actual Hono application there with a local D1 binding and inject failures at specific boundaries. The other HTTP suites also run the bundled Worker through Wrangler. Code executed only in isolated workerd, SQLite triggers, remote D1 and browser tests contributes no Node hits. Validate those behaviors independently through the [Access verification map](#access-verification) and staging. A covered declaration does not prove an invariant.

The initial floors follow observed all-file coverage of about 91% statements, 85% branches, 92% functions and 93% lines. Separate branch floors protect domain, application, infrastructure and contract code. Review missed denial, lockout, recovery, race and rollback paths before adjusting a floor. Explain denominator or toolchain changes in review and keep high-value behavioral assertions. A new module must enter the measured scope even before its tests are complete.

## Access verification

- [Policy and operator targets](../tests/access.test.ts) cover deadlines, edit permissions, schemas and installation selection.
- [Sessions](../tests/sessions.test.ts) cover cookies, replay, expiry and independent sign-ins. [Issuance](../tests/issuance.test.ts) covers response preparation, scoped cleanup and safe diagnostics.
- [Authorization](../tests/authorization.test.ts) checks installation isolation, stale actors, owner protection and recovery. [Concurrency](../tests/concurrency.test.ts) checks credential races, lockout, audit rollback and D1 guards.
- [HTTP](../tests/http.test.ts) checks origins, request limits and excluded routes. [Contract tests](../tests/contract.test.ts) compare generated schemas with Worker responses.

## Catalog and idempotency verification

`pnpm test:idempotency` selects the six idempotency suites and [migration tests](../tests/catalog-migrations.test.ts). Use `pnpm test tests/idempotency.test.ts` for pure policy feedback without starting Wrangler or `pnpm test:idempotency -t DB-10` to focus on a particular case. See [decision 005](005-idempotency.md) for the durable contract and the [Catalog regression index](../specifications/catalog/Testing.md) while Catalog development is active.

The shared write regression must continue to cover canonical keys and fingerprints, strict bounded snapshots, independent actor/operation/installation scopes, replay before resource/version checks, concurrent winners and conflicting payloads, exact single- and multi-row assertions, guarded no-ops, typed preconditions, transactional postconditions, complete rollback on audit or completion failure, recovery after real commit with lost acknowledgement, corrupt-record denial, reauthorization before replay and at write boundaries, 24-hour expiry and bounded cleanup, execution budgets and fresh/populated migration compatibility. Preserve the existing behavioral tests, not just coverage percentages. The accepted release-compatibility limitation is documented in decision 005.

- [Pure tests](../tests/idempotency.test.ts) pin the fingerprint format, header, response and retention rules. [Catalog contract](../tests/catalog-contract.test.ts), [domain](../tests/catalog-domain.test.ts) and [database](../tests/catalog-database.test.ts) suites remain in the full gate.
- [D1 writes](../tests/idempotency-d1.test.ts) coordinate independent callers after planning. Check product, stock, audit and completion directly. Only acknowledgement loss and selected faults are injected around real D1. [HTTP](../tests/idempotency-http.test.ts) mounts test-only routes on a private Hono app and checks production exclusions. [Cleanup](../tests/idempotency-cleanup.test.ts) checks the expiry query plan, caps, replacement and scheduler failures.
- [Category examples](../tests/idempotency-category.test.ts) verify indexed set updates, equal-size membership swaps, strict DTO projections and rollback after audit triggers. [Execution limits](../tests/idempotency-limits.test.ts) reject bad plans before dispatch and exercise 64 statements and 20,000 direct rows on local D1. These fixtures expose no production route. Recheck exact trigger errors on Wrangler upgrades. Migration tests preserve the previous replay data and schema while adding the assertion trigger.
- Reuse the [Wrangler harness](../tests/harness.ts) and [scoped fixtures](../tests/idempotency-fixture.ts) within a suite. Use fresh synthetic identities, resources and keys. Restore global fault triggers in `finally`. Apply real migration files to fresh and populated earlier schemas. Never reuse a mutable developer database, credentials or a previous run's database. No root setup, browser installation or remote resources are needed for backend tests.

During development, run focused suites first and the measured CI-equivalent gate once on the final tree. Reuse compatible installed dependencies, the pnpm store and ignored Wrangler tooling caches. The local synthetic demo database can persist for manual exploration; automated tests must not share it or reuse mutable state from a previous run. Consider immutable, version-keyed test snapshots only if measured startup/migration overhead justifies the complexity; migration acceptance must still apply the actual migration history to fresh and earlier schemas.

### Production Categories API

Run a focused file, select a case by its acceptance ID, or check order independence with a recorded seed.

```sh
pnpm test tests/categories-domain.test.ts
pnpm test tests/categories-http.test.ts tests/categories-contract.test.ts
pnpm test tests/categories-writes.test.ts
pnpm test tests/categories-plans.test.ts
pnpm test tests/categories-delete.test.ts -t CAT-25
pnpm test tests/categories- --sequence.shuffle --sequence.seed=1903
```

- [Domain](../tests/categories-domain.test.ts) exercises initial ordering, equal timestamps, omission and null, effective changes, no-ops, clock regression and arithmetic boundaries without Wrangler.
- [HTTP](../tests/categories-http.test.ts) covers sessions, role and origin policy, preflights, strict requests, installation isolation, counts, literal name-only search and pagination. [Contract](../tests/categories-contract.test.ts) compares pinned Zod, the generated input and output schemas and the bundled Worker. Keep raw duplicate-key cases, escaped names, Unicode and UTF-16 boundaries.
- [Writes](../tests/categories-writes.test.ts) verify real D1 effects, replay, authorization changes, response loss, controlled races, expired-key replacement and rollback. Use the pre-dispatch hook to introduce drift after planning. Always remove temporary triggers in `finally`.
- [Query plans](../tests/categories-plans.test.ts) capture bound SQL from production requests and run `EXPLAIN QUERY PLAN` on the same local D1 database. Check relevant searches and indexes, shared filters, ordering and SQL pagination. See [observed plans and scan costs](004-catalog-persistence.md#category-reads-and-query-plans). Avoid matching a complete SQLite plan.
- [Deletion](../tests/categories-delete.test.ts) measures compact tuple sizes in UTF-8 and checks the actual batch bindings. Cover zero, 128, both sequences spanning multiple chunks, the largest fitting fixture and its first oversized successor. The current mixed fixture fits 4,075 active members (507,811 bytes) and rejects 4,076 (507,932 bytes) before dispatch. These numbers depend on that data. Preserve later-chunk version and equal-count swap tests, exact integer and time limits, replay and rollback on late audit, postcondition and completion faults.

The [category fixture](../tests/categories-fixture.ts) uses only the harness's ephemeral migrated D1 binding. Each integration file reuses its own Worker across serial cases. Each case creates fresh staff, resource IDs and keys. The Vitest cleanup restores the prior singleton and removes newly inserted catalog rows, associated configurations and test-owned assets. Audit and replay queries and cleanup are scoped to the test actors and category or product operations. Preserve unrelated synthetic Access data. Never point this cleanup at a persistent database or run cases concurrently on the same binding.

### Production Products API

Run `pnpm test tests/products-` for the full product slice or add `-t PROD-14` to focus on interleavings. The [product fixture](../tests/products-fixture.ts) reuses the isolated category harness and its actor-scoped cleanup.

- [HTTP](../tests/products-http.test.ts) checks origin and key scope, roles, session loss, isolation, per-object duplicate detection and the 8192-byte limit. [Contract](../tests/products-contract.test.ts) compares the five generated operations and bundled Worker responses.
- [Reads](../tests/products-reads.test.ts) cover literal normalized search, combined filters, stock thresholds, pagination, active joins and category deletion. [Plans](../tests/products-plans.test.ts) run EXPLAIN on bound production SQL. See [observed access paths](004-catalog-persistence.md#product-reads-and-query-plans).
- [Domain](../tests/products-domain.test.ts) and [writes](../tests/products-writes.test.ts) exercise configuration lifecycle, prices, exact thousandths, versioning, order, no-op, historical references and the image boundary.
- [Concurrency](../tests/products-concurrency.test.ts) interleaves competing requests immediately before dispatch and injects trigger faults around real D1 writes. [Replay](../tests/products-replay.test.ts) checks prior snapshots, scope, expiry and lost acknowledgement with and without an available recovery lookup. Compare stored rows, revisions, audit and completion records after each fault.

#### Catalog Unicode regression

At the reviewed commit `00b3b0a`, the bundled Worker accepted separate raw product POSTs with `{"name":"Tea\uD800"}` and `{"name":"Tea\uDC00"}`. Each returned 201, committed one product, one `product.created` audit and one completion, and replayed the original escaped response byte for byte. On Wrangler 4.177.0 local D1, both `hex(name)` and `hex(normalized_name)` ended in `EDA080` for the high surrogate and `EDB080` for the low surrogate. Both column reads and the list GET decoded each invalid sequence as three U+FFFD characters. This observation is local to the harness.

Run `pnpm test tests/catalog-contract.test.ts tests/categories-contract.test.ts tests/products-contract.test.ts`. Check decoded searches directly at the schema boundary because URL encoding can replace unpaired surrogates. The bundled Worker tests distinguish 422 field errors from 400 JSON syntax errors and compare products, categories, configurations, menu revision, business audits and replay records in isolated D1. Valid supplementary characters and accented display text must survive persistence, literal search and same-key replay.

## Staging validation

[Target tests](../tests/staging.test.ts) exercise inventory, manifest, credential and remote D1 safeguards with fictional data. [HTTP tests](../tests/http.test.ts) exercise all five preflight methods, origin rejection, limits and response headers. After installing both packages run `pnpm staging dry-run --instance example --env staging` for local Worker bundling and Static Assets checks. See the [runbook](staging.md). The [real browser and Backend suite](../../specifications/peding-automated-integration-tests.md) is deferred.

Before release, verify exact assertion-trigger error markers on remote D1, credentialed category and product preflights, authorized replay and a representative large atomic deletion near the byte budget. Check normalized name searches, deep pages, rows read and latency on realistic data. The example dry-run exercises local bundles and assets only.

## Production media and recovery

Run `pnpm test tests/media- tests/catalog-migrations.test.ts tests/staging.test.ts tests/idempotency-cleanup.test.ts tests/products-concurrency.test.ts --maxWorkers=4` for the focused gate. To vary order run `pnpm test tests/media- --sequence.shuffle --sequence.seed=505`. The [harness](../tests/harness.ts) runs two Workers with separate ephemeral D1 databases and R2 buckets. The [fixtures](../tests/media-fixture.ts) use synthetic images. No persistent database, R2 credential or networked bucket is required.

- [HTTP and contract](../tests/media-http.test.ts) exercise all four routes, the bundled Worker and product writes, authentication, preflight scope, the binary response and schema, independent installations, interrupted streams and a valid PNG padded to exactly 2 MiB. Verify the original bytes and independent SHA-256.
- [Image validation](../tests/media-validation.test.ts) patches only the headers of small fixtures for side and area boundaries. Keep genuinely encoded baseline and progressive JPEG, transparent PNG, lossy and lossless WebP and animation fixtures. Verify the 422 envelope, zero reservations, metadata, business audits and completions, and no R2 write. Synthetic boundary cases exercise structural checks without decoding large rasters.
- [Recovery](../tests/media-recovery.test.ts) intercepts actual binding calls at reservation, conditional create, finalization and reconciliation. Check the stored generation, exact bytes, audit, completion and absence of partial effects. A delayed conditional create lands after four negative HEADs and a new generation for the same client key. Check private old bytes, blocked reads and associations, safe removal, retained tombstone and reset schedule.
- [Product and delete races](../tests/media-products.test.ts) place the competing mutation just before dispatch. Check both winners, historical references, stored pairs, product snapshots, order and publication parity with the domain. Hold or reject R2 access during DELETE and replay. Verify one deletion audit and one empty 204 completion, missing metadata, immediate denial of reads and associations, retained private bytes and subsequent scheduled removal.
- [Maintenance and query plans](../tests/media-maintenance.test.ts) use bound production SQL. Check the backlog sample, both partial indexes, separate concurrent pages, all five intervals, interrupted and stale claims, failed scheduling, deadline deferral, independent jobs and sanitized logs. [Migration](../tests/catalog-migrations.test.ts) and [target](../tests/staging.test.ts) tests cover fresh and populated databases, exact inventory and denial of unapproved bindings.

These tests verify local behavior, including R2 conditional creation and provider checksums in the emulator. They cannot establish remote timing, retention cost, effective Access policies, bucket privacy or production capacity. Repeat the [release checks](staging.md) under separate authorization.

### Bodyless media requests over HTTPS

Run `pnpm test tests/media-http.test.ts tests/media-products.test.ts` for the direct regression. The shared GET and DELETE validator accepts a missing stream or EOF after zero bytes, including empty chunks. A zero length header does not prove emptiness. Check cancellation on the first nonempty chunk, interrupted input, the 8192-byte Manager limit, strict keys and queries, and identical authorization on replay. The direct D1/R2 tests check historical references, one deletion audit and empty completion, zero storage access on DELETE and replay, and separate scheduled removal.

Also repeat the [Manager HTTPS exercise](../../orient-system-management/documents/testing.md#local-product-acceptance) with `./dev --servers` in an isolated checkout. Direct Worker calls can omit the empty stream supplied by Wrangler's HTTP transport. On the FE-05 correction to `97e694b`, a referenced DELETE returned 409 and unreferenced requests and matching replays returned 204. Across two HTTP client runs and two Chromium runs, disposable D1 held 12 distinct retirements, 12 deletion audits and 12 empty 204 completions. Six matching HTTP client replays added no audits or completions. This is local transport evidence only.

### BE-05 local verification

On 2027-01-01 the final focused run passed **106 tests in nine files**. The first default-parallel coverage run timed out in a combined MIME case and the existing PROD-16 rollback case. After separating unsupported bytes from misleading MIME, `pnpm coverage` passed 402 of 403 tests with only PROD-16 timing out at five seconds. The full `pnpm coverage --maxWorkers=4` run passed **403 tests in 37 files** with the original timeouts and coverage floors.

| V8 measure | Covered / total | Coverage |
| ---------- | --------------- | -------- |
| Statements | 1707 / 1752     | 97.43%   |
| Branches   | 1187 / 1243     | 95.49%   |
| Functions  | 373 / 374       | 99.73%   |
| Lines      | 1538 / 1563     | 98.40%   |

Local D1 and R2 evidence included the following results.

- DELETE and authorized replay made zero storage calls while the object remained byte-identical. D1 contained zero ready assets, one upload audit, one deletion audit and two completions including the empty 204. Maintenance removed the object and kept the retired row. An uncommitted delete left the ready asset and bytes intact.
- Two concurrent invocations claimed 32 distinct keys. With 420 overdue periodic rows and sustained urgent arrivals, three successive pages each attempted 12 urgent and four periodic keys. The first page removed both a fresh retirement and a real expired reservation. The test observed 48 distinct HEADs, two DELETEs and 408 old rows still due. Each full page issued 19 SQL statements. Local EXPLAIN confirmed the ordered backlog sample on `media_due` and indexed class selection on `media_cleanup_due` and `media_verification_due`.
- The exact 2 MiB PNG round-tripped unchanged. Synthetic 4096 × 1, 1 × 4096 and 4000 × 3000 headers passed. Out-of-range headers, APNG and animated WebP left no reservation or business effects. All nine migrations applied to a fresh installation. A populated upgrade preserved pending, ready and retired rows, due dates, historical references and prior replay data. Foreign key checks were clean.

Static checks, OpenAPI 3.1 generation (19 operations, four media operations), Worker bundling and the credential-free example staging dry-run passed under Node 26.13.0, pnpm 10.34.10 and Wrangler 4.177.0. The staging example resolved the fictional private `MEDIA` binding and verified local SPA routes, MIME, headers and caching. Wrangler requires local loopback access. This evidence does not cover the CI Node runtime or any remote operation.

### BE-05 final remote CI evidence

The reviewed revision `e4865259e81d6caa1f1f2fe2b4897aef1fd6fd67` merged in PR #19 at `9f26a772140e40b6d677f94d0adf854a44a70687`. [Backend CI](https://github.com/tatsunorijp/orient-system/actions/runs/53174285668) passed 403 tests in 37 files in 123.90 seconds, with 97.43% statements, 95.49% branches, 99.73% functions and 98.40% lines. Static checks, OpenAPI generation and Worker bundling passed. [Manager CI](https://github.com/tatsunorijp/orient-system/actions/runs/53174285722) passed 355 Vitest and 86 Chromium tests and both builds; [staging configuration dry-run](https://github.com/tatsunorijp/orient-system/actions/runs/53174285671) passed. These published logs were independently inspected; no independent local rerun or remote deployment was performed. All nine migrations and the private R2 binding still require appropriate remote qualification. The historical [acceptance matrix](https://github.com/tatsunorijp/orient-system/blob/9f26a772140e40b6d677f94d0adf854a44a70687/orient-system-be/specifications/catalog/Testing-BE-05.md) is retained in Git history.

### FE-05 final backend regression evidence

The scoped media HTTP fix in PR #20 (`6f6fcaaeb7ffcc0b88da536ba50907de9f94dcfb`, merged develop `a7ab60d043bcea6b927c3333ec272426e94e33ee`) passed [Backend CI](https://github.com/tatsunorijp/orient-system/actions/runs/53238676391): 406 tests in 37 files, 155.46 seconds, 97.47% statements, 95.56% branches, 99.46% functions and 98.42% lines. Static checks, OpenAPI generation and Worker bundle passed. [Manager CI](https://github.com/tatsunorijp/orient-system/actions/runs/53238676381) passed 388 Vitest and 92 Playwright cases and both builds; [staging dry-run](https://github.com/tatsunorijp/orient-system/actions/runs/53238676341) passed. No new migration or dependency was added in FE-05. This is verified CI evidence, not a remote deployment or independent local reproduction. Preserve the local HTTPS media evidence above and the remaining release prerequisites.

## Menu API and ordering

Run `pnpm test tests/menu- --maxWorkers=4` for the menu slice. Add `tests/categories-delete.test.ts`, the category and product HTTP and contract suites, product plans, media HTTP, products and maintenance, Access and staging targets when touching shared code. Run `pnpm test tests/menu-plans.test.ts --silent=false --reporter=verbose` to print the measurements and bound plan details without SQL parameter values.

- [HTTP and OpenAPI](../tests/menu-http.test.ts) cover MENU-01, 05, 10 and 11. Verify exact role and origin policies, key preflight, bodyless EOF, query rejection, decoded duplicate fields, the inclusive 128 KiB cap with missing and false lengths, aborted streams and the three generated operations. Compare the bundled Worker with generated schemas.
- [Reads](../tests/menu-reads.test.ts) cover MENU-02 through 04. Interleave a real append after the snapshot but before projection. Check joined DTOs, full counts, ties, a missing revision, invalid category and image references, no menu storage calls, 128 visibility combinations and publish, unpublish and republish using shared private R2 bytes. Separate Workers verify PYG and USD. [Target tests](../tests/staging.test.ts) check the inventory and manifest.
- [Domain](../tests/menu-domain.test.ts) and [writes](../tests/menu-writes.test.ts) cover MENU-05 through 07. Verify sparse and tied sequences, preserved rows, effective changes, clock and integer bounds, normal CRUD after reorder, historical receipts, semantic identity, expiry and authorization.
- [Concurrency and rollback](../tests/menu-concurrency.test.ts) cover MENU-08 and 09. Pause after the planning batch. Interleave category and product writes, another reorder, unauthorized actors, equal-count swaps or late-chunk drift. Fault each write stage and use temporary SQLite triggers after audit. Compare actual rows, singleton, audits and completions. Lose a real commit acknowledgement with available, unavailable and denied recovery.
- [Capacity and plans](../tests/menu-plans.test.ts) cover MENU-10 on the production handlers. Keep the whole batch within [decision 005](005-idempotency.md#execution-budgets). Measure compiled SQL and bindings, including executor statements. The first oversized fixture must return 503 without partial data or a business batch.

### Menu capacity

One isolated local run on Node 26.13.0, pnpm 10.34.10 and Wrangler 4.177.0 produced the following measurements. All sizes are bytes. The final column gives elapsed milliseconds for admin GET, public GET and PATCH, including local binding overhead. Timings vary with load.

| Real categories / enabled products | Admin / public JSON | PATCH JSON | Statements | SQL total / largest | Binds total / largest count | String bytes total / largest value / largest statement | ms            |
| ---------------------------------- | ------------------- | ---------: | ---------: | ------------------- | --------------------------- | ------------------------------------------------------ | ------------- |
| 60 / 300                           | 154,859 / 53,566    |     15,940 |         19 | 5,108 / 656         | 58 / 12                     | 85,293 / 31,093 / 31,106                               | 37 / 11 / 79  |
| 1 / 1,499                          | 743,798 / 266,988   |     58,571 |         24 | 7,587 / 656         | 68 / 12                     | 502,316 / 65,478 / 65,491                              | 53 / 20 / 108 |
| 1,500 / 0                          | 357,446 / 57        |    105,041 |         19 | 4,716 / 656         | 58 / 12                     | 252,749 / 65,518 / 65,531                              | 27 / 6 / 80   |

The fixtures reverse the category order and the first group's products. The 1,499-product case uses 16-digit prior positions and versions and 15-digit timestamps. It exercises multiple update and proof chunks and 1,500 direct business rows including the singleton. A change can affect at most 1,501 direct rows. The empty-category case demonstrates why a 64 KiB wire limit would be insufficient. The [compact fingerprint](005-idempotency.md#production-menu-adapter) fits separately. The 1,501-member case fails both complete reads and fresh planning. An oversized submitted array fails before planning. These measurements use short display fields. Longer names, descriptions and URLs increase response sizes. The [observed plans](004-catalog-persistence.md#menu-snapshots-and-query-plans) include scans and temporary sorts. Requalify actual target sizes, limits and latency before release.

### Menu admission

Run `pnpm test tests/menu-capacity.test.ts tests/menu-plans.test.ts -t MENU-13 --silent=false --reporter=verbose` to exercise [boundary writes](../tests/menu-capacity.test.ts) and print [bound plan measurements](../tests/menu-plans.test.ts). The production handlers run against the harness's isolated migrated D1 and R2 bindings. Interleavings, failure injection and acknowledgement loss are local test controls.

Check all four fresh additions against the [capacity error contract](API-Contract.md#menu-capacity). Require `422 MENU_CAPACITY_EXCEEDED`, the exact message and a UUID matching `X-Request-Id`. Confirm invalid fields and references still return `422 VALIDATION_ERROR`, stale versions return `409 VERSION_CONFLICT` and lost admission races return `409 CATALOG_CONFLICT`. Compare persisted state before and after rejection. For a committed last-slot creation with lost acknowledgement and unavailable lookup, require `503 SERVICE_UNAVAILABLE` followed by byte-identical authorized replay with one audit and one completion.

On 2027-01-02, category creation, enabled product creation, first enable and re-enable each took the last place, followed by a complete GET, effective full reorder and verified GET at 1,500. Authorized replay returned the original bytes without probing capacity or dispatching another write. The four fresh requests against a full menu all returned 422 without a business batch. D1 comparisons covered categories, products, both configurations, revision and time, audits, completions and assertion rows.

Five races for the final slot interleaved category creation with another category, product creation or enabling. Each produced one audit and one completion and advanced the revision from 1 to 2. Each losing request returned 409 and left the winner's state unchanged. In three further tests, direct changes filled the menu without moving the observed tail or revision. The guard still rejected the planned addition. A completion trigger fault restored the entire prior state. Losing the acknowledgement after a real commit recovered the stored 200 with one audit and one completion.

At capacity, image publication and public menu membership changed together as tracked stock and manual availability changed. Ordinary edits, group moves and non-menu creation made zero admission probes. A 1,502-entity import allowed edits and a move, then disabling and category deletion restored the complete read at 1,500. Product deletion allowed a previously rejected category creation under a new key. The original key had no completion.

With 60 empty categories and 1,439 enabled products, an enabled product creation with inventory used a 20-statement business batch (4,392 SQL bytes and 95 bindings). The existing order read and guard measured 352 and 389 SQL bytes with one and four binds respectively. The guard reported 2,940 rows read and zero written. Repeating the captured advisory SELECT at 1,500 and 2,500 combined entities read 2,941 rows each time. These counts include the singleton. Both plans used the partial active category index, scanned menu configurations, probed products by primary key and needed no temporary sort. See [scan limitations](004-catalog-persistence.md#menu-admission). These local measurements do not predict remote D1 cost or latency.

### Local menu HTTPS verification

For MENU-12 use a disposable checkout with fresh local secrets, synthetic owner, admin and user accounts, migrations through 0008 and empty emulated D1/R2 state. Start `./dev --servers` and trust its temporary certificate for localhost only. Never reuse the operator database or remote bindings.

On 2027-01-02, actual HTTPS requests through this launcher returned 401 signed out, 200 for the empty PYG public menu, 204 for the exact keyed preflight and 200 for the staff user snapshot. The user PATCH returned 403. An owner replacement of exactly 131,072 bytes advanced revision 4 to 5. An admin reversed it to 6. The original authorized replay returned 5 and the fresh GET returned 6. A 131,073-byte request returned 413. A synthetic private PNG returned 404 before association, then 200 with the original 69 bytes, 404 after unpublishing and 200 after restoring availability. Public menu membership followed each change. This exercise used no intercepted faults. The race and recovery cases above use direct application calls with controlled binding interleavings. Remote release checks remain separate.

A second HTTPS exercise reached 1,500 entities with two real categories and 1,498 products. Of those products, 1,497 had 100-character names, 150-character subtitles and 1,000-character descriptions using three-byte UTF-8 characters, maximum-safe tied positions and versions one below the ceiling. The admin and public responses measured 6,399,205 and 5,873,124 bytes respectively. A combined reversal and same-key replay both returned 200. A fresh admin read verified every reversed ID, preserved long text and the maximum safe resulting version.

### BE-06 local gate

On 2027-01-02 the focused run passed 197 tests in 17 files. The full default-parallel coverage run passed 469 of 471, with PROD-16 rollback and MEDIA-02 unsupported formats exceeding five seconds. These cases passed separately with one worker in 1,463 ms and 217 ms respectively. The full `pnpm coverage --maxWorkers=4` rerun passed **471 tests in 43 files** with unchanged timeouts and thresholds.

| V8 measure | Covered / total | Coverage |
| ---------- | --------------: | -------: |
| Statements |   1,925 / 1,973 |   97.56% |
| Branches   |   1,304 / 1,365 |   95.53% |
| Functions  |       421 / 422 |   99.76% |
| Lines      |   1,726 / 1,753 |   98.45% |

Static checks, OpenAPI 3.1 generation with 22 unique operations, Worker dry-run bundling (395.21 KiB gzip) and credential-free example staging dry-run (395.29 KiB gzip API, 13 Manager asset files) passed. This used the same Node, pnpm and Wrangler versions as the capacity run. No CI changes, remote checks, migrations or deployments were part of the gate.

### BE-06 MEDIUM-01 local gate

On 2027-01-02 the [admission regressions](#menu-admission) passed alongside menu HTTP, plans and concurrency, category writes and product concurrency. The focused run passed **131 tests in six files**. Default `pnpm coverage` passed 487 of 488 tests. The existing PROD-16 ignored writes and trigger drift test exceeded its five-second timeout (5,425 ms) and passed alone with one worker in 1,418 ms. The full `pnpm coverage --maxWorkers=4` run passed **488 tests in 44 files** in 59.88 seconds with unchanged timeouts, thresholds and CI configuration.

| V8 measure | Covered / total | Coverage |
| ---------- | --------------: | -------: |
| Statements |   1,933 / 1,981 |   97.57% |
| Branches   |   1,315 / 1,376 |   95.56% |
| Functions  |       421 / 422 |   99.76% |
| Lines      |   1,732 / 1,759 |   98.46% |

Static checks, OpenAPI 3.1 generation (22 unique operations), Worker bundling (395.41 KiB gzip) and the credential-free example staging dry-run (395.49 KiB gzip API and 13 Manager assets) passed. The same local toolchain and nine migrations were used. No remote services were provisioned, migrated or deployed.

### BE-06 capacity error verification

On 2027-01-02, all 64 tests in the menu capacity, menu HTTP, menu plans, category contract and product contract suites passed with four workers. Default `pnpm coverage` passed 488 of 489 tests. The existing PROD-16 rollback case exceeded five seconds (5,350 ms). The full `pnpm coverage --maxWorkers=4` run passed **489 tests in 44 files** in 56.03 seconds with unchanged timeouts and thresholds. Coverage was 97.57% statements, 95.56% branches, 99.76% functions and 98.46% lines.

Static checks passed. Of 22 generated OpenAPI 3.1 operations, only `createCategory`, `createProduct` and `updateProduct` advertised both 422 codes. Worker bundling and the credential-free example staging dry-run passed locally on Node 26.13.0, pnpm 10.34.10 and Wrangler 4.177.0. No remote deployment or Manager interaction was tested.

### BE-06 final CI evidence

PR #21 and the specific capacity-error follow-up PR #22 are merged at develop `0ae314d407f3924543f5c28599897f815b14a4be`. At reviewed PR #22 head `24aca68bfebba8c995cd78a8be69abb8c1218eaa`, [Backend CI](https://github.com/tatsunorijp/orient-system/actions/runs/53320452221) passed all 489 tests in 44 files in 145.14 seconds, with 97.57% statements, 95.56% branches, 99.76% functions and 98.46% lines. Static checks, OpenAPI generation (22 operations) and bundle passed. [Manager CI](https://github.com/tatsunorijp/orient-system/actions/runs/53320452223) passed 388 Vitest and 92 Chromium cases and both builds. [Staging configuration dry-run](https://github.com/tatsunorijp/orient-system/actions/runs/53320452256) passed. These logs were inspected, not independently rerun. The [retired acceptance matrix](https://github.com/tatsunorijp/orient-system/blob/0ae314d407f3924543f5c28599897f815b14a4be/orient-system-be/specifications/catalog/Testing-BE-06.md) preserves historical requirements. Nine migrations remain unchanged. Local standard-parallelism timeout and successful four-worker rerun remain recorded above. Remote D1/R2, CURRENCY configuration, Access/public routing and manual qualification remain separate release prerequisites.
