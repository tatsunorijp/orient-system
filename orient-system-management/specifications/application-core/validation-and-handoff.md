# Validation and handoff

## Baseline and previous fixes

Main commit `6feaa73f519c7fa576ad0d4f540a6264cace762e` passed Manager validation. The existing TextField supports native React 19 refs, password-only accessible show/hide labels, native form props and a single stable input. The warning and off Switch colors are corrected in semantic CSS and tested in both themes. Retain these regressions. The permanent design-system guide reports stale Figma annotations (19:98, 23:3563, 23:3545 and the warning descriptions) and a checked-track contrast caveat on the dark muted surface. Do not claim those were fixed without the current Figma evidence; no Figma writes in this phase.

## Acceptance checklist

- [ ] Frozen install reproducible; Manager lockfile independent; only approved runtime dependencies added. Existing backend code, lockfile and CI unchanged.
- [ ] `pnpm dev` and production preview run with configuration error handling; public placeholder works without live backend. Missing, malformed and unsafe config never triggers an API request. No embedded secrets, real personal data, production URL or tenant switching.
- [ ] HTTP tests cover URL origin restrictions, credentialed requests, JSON content-type, cancellation, success decoding, invalid JSON/envelope, HTTP errors and request IDs/Retry-After. No unsafe automatic retries or raw payload logs. No network calls to real infrastructure in CI.
- [ ] Query tests cover pending, success, valid cached session/refetch, both session 401 codes, 403, network/5xx, malformed DTO, manual retry and obsolete responses after invalidation. No protected rendering on unknown or denied access; no duplicated session identity or auth bypass. Safe internal return paths are tested against malicious/malformed destinations.
- [ ] Route tests cover `/`, `/login`, `/dashboard`, not-found, direct navigation, refresh and back/forward. Verify layout under authenticated mock, responsive navigation, current state, collapsed accessible name and keyboard focus. Internal routing does not reload the application. Include loading and error states.
- [ ] Existing Storybook stories remain component-focused. Use existing stories for component regressions; use app tests or test-only fixtures for compositions. No test-only auth or Storybook code in the app bundle. Check both themes and small screens. Do not delete passing tests simply to adapt changed scaffold headings; replace smoke expectations with meaningful checks.
- [ ] Lint enforces relevant module boundaries for the new folders; check representative prohibited imports. Keep no unused empty directories, premature layers or circular dependencies.
- [ ] Permanent docs are updated to reflect actual tools, config, route/query/session boundaries and commands; links resolve after temporary material is retired. No new AGENTS.md unless a demonstrated need is approved. Report any unverified HTTPS/browser/visual checks and remaining Phase 4 work.

## Commands

From `orient-system-management/` (after installing and pinning the new dependencies):

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm build
pnpm build:storybook
pnpm exec playwright install --only-shell chromium
pnpm test:e2e
```

Use `--with-deps` on Linux if needed. Maintain the dedicated validation-only GitHub Actions workflow. Existing Playwright tests serve the production app and static catalog on loopback 4173/4174; use deterministic test route interception or an isolated fixture server for the config/session responses. No real customer services or credentials. Do not weaken the test suite to accommodate configuration. WebKit/touch and broader automated accessibility checks remain useful follow-ups, but do not introduce new packages or change browser CI scope without an explicit decision. Report actual passed counts and all skipped/failed checks, including known local browser launch limitations.

## Documentation and cleanup

Update `documents/architecture.md`, `decisions.md`, `state-management.md`, `testing.md`, the Manager README and documents index only as necessary. A focused durable API/config guide is appropriate if the content is no longer concise in existing files; link to the backend contract instead of duplicating its entire contents. Mark implemented versus planned behavior accurately. Keep AGENTS instructions short and remove obsolete wording after the actual integration. Maintain `specifications/README.md` as the temporary index.

Keep root `specifications/all/`, the relocated `orient-system-be/specifications/login/`, and the Figma audit snapshot. The latter remains useful while Figma annotations/visual validation are pending. Once the lead accepts the high-priority fixes, `orient-system-management/specifications/design-system/password-and-contrast.md` may be retired after verifying its durable information and references. Do not delete unrelated specs automatically. After approval of Phase 3, remove this temporary application-core folder and its index entry; no permanent guide, build or runtime may depend on it.

## Handoff report

Provide a short report in English: changed files or modules, decisions and exact new versions, validation commands and outcomes, unresolved gaps, and what Phase 4 must implement. Preserve independent deployment and the fixed backend session semantics. No commit, push, deploy or remote provisioning without a separate request.
