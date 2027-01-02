# FreeSocial desktop preview 0.1.0

[Product brief](product.md) · [Delivery plan and T01](delivery.md) · [Architecture](architecture.md) · [Standards and gates](../engineering-standards/adoption.md) · [Original design checks](verification.md)

[Development diagnostics](development-tracing.md) cover startup, dispatch, queue waits, publication steps, DSphere calls and model requests in unpackaged builds. Trace files stay in the local application profile.

**Desktop · [Monitoring navigation](product.md#desktop-navigation--11).** The standalone Monitors route and its shortcuts are hidden. The [dashboard](product.md#desktop-dashboard--12) omits monitor counters, activity charts and prompts. Confirmed profiles supply the platform totals and account growth. Saved post comments still contribute to the inbox count. Comments Inbox and both READMEs no longer direct users to the hidden screen. This UI change leaves existing schedules, stored history and collection behavior untouched.

`pnpm build`, `pnpm lint` and `git diff --check` passed. The updated renderer fixture compiled. Automated execution remains paused and the running app has not been restarted.

**Dashboard · [Account growth](data.md#dashboard-account-growth--10).** Four linked profile charts use the existing SQLite daily history query for the selected account. The default is 30 local days with 7 and 90 day options. Hover or use the arrow keys to compare dates. Counts preserve source units, missing observations leave gaps and the delta compares the inspected reading with the first available reading for that metric in range. No schema or collection changes.

`pnpm build`, `pnpm lint` and `git diff --check` passed. New calculation and renderer fixtures compiled. Automated test execution remains paused at the owner's request. The desktop view has not been visually verified.

**Desktop · [Settings](setup.md#desktop-settings--10).** The sidebar and native File menu open the app preferences page. The dashboard tray indicator links to the same page. Language and background tray mode use the existing SQLite preferences. Appearance keeps the existing local theme selection and supports following system changes. Schedule now focuses on scheduled work. Both READMEs describe the new navigation.

`pnpm build`, `pnpm lint` and `git diff --check` passed. The renderer fixtures cover navigation, language, appearance and tray mode. Automated execution remains paused at the owner's request. The running desktop and native shortcuts have not been checked.

**Schedule · [Calendar and queued cancellation](schedule-calendar.md).** The calendar opens on the next queued delivery in local time. Select a day for its agenda or use List to see every pending delivery and the next saved run of each monitor and account sync. The old schedule query stopped after 100 rows. The social runtime now reads all pending rows and includes post titles. Canceling from either view checks the active workspace, delivery, account, due time and scheduled state before signaling the queue. A stale confirmation cannot stop a job already in progress. Other workspaces offer an explicit switch that preserves the schedule view. No database migration is needed. The [runtime fixture](../../tests/schedule-calendar.test.ts) and [renderer fixture](../../tests/renderer.test.ts) cover selection, confirmation, scope, cancellation races and persistence. The desktop build, targeted formatting and whitespace checks passed. Automated execution remains paused.

**0.9 Accounts · [Recurring sync](account-center.md#recurring-sync--09).** The Account Center drawer stores opt-in periods from 15 minutes to daily, initially suggesting 30 minutes. The existing scheduler checks due work across brands while the app or tray is running. It claims one due read, revalidates the account and schedule, preserves pending manual reviews and pauses on changed identity. Only profiles matching a previously reviewed reference can be saved automatically. Session-only schedules never open a custom page. [Scheduler fixture](../../tests/scheduled-account-sync.test.ts).

**0.9 Social data · [Daily history](data.md#daily-history--09).** SQLite stamps each original observation with a local day and UTC offset. New monitor readings also retain their binding and captured comments. The typed account.profileDays and watch.days operations return daily points over a requested range of up to 366 days. Older watch observations lack binding evidence and remain in the original history. [Daily fixture](../../tests/daily-history.test.ts) and [watch coverage](../../tests/social.test.ts).

**0.8 Accounts · [Live sync preview](account-center.md#live-sync-preview--08).** The manual sync drawer shares the validated DSphere viewport with the opening drawer. It updates from the selected tab through sign-in verification, freezes at review and drops the image on dismissal. No screenshot enters the stored profile, the daily data or a scheduled job. The [preview fixture](../../tests/account-sync-preview.test.ts) covers more than four frames. The optional typed event port reuses the existing IPC channel.

The integrated desktop build, TypeScript and targeted formatting checks passed. New and existing fixtures were compiled. Automated execution and live DSphere checks remain paused at the operator's request. No existing account was enrolled and no release was made.

**0.7 Accounts · [Sync progress](account-center.md#account-sync-panel--07).** Both Account Center sync buttons now open a bilingual drawer. The social runtime reports scoped steps through the existing job queue. The drawer distinguishes the read, stored review copy and sign-in result. Operators can stop one request, retry a failed read, discard the pending sample or save it after review. The timeline uses the existing queue event channel. [Runtime fixtures](../../tests/account-sync-progress.test.ts) cover step order, cancellation and session-only checks. The [renderer fixture](../../tests/renderer.test.ts) covers both entry points and in-place review. Desktop build and formatting checks passed. Automated and live testing remain paused by request.

**0.6 Accounts · Opening panel.** [Opening a bound account](account-center.md#account-opening-panel--06) shows a localized drawer from the roster or Account Center. The optional progress callback carries scoped steps and the latest verified JPEG through the desktop event bridge. DSphere provides the tab reference before capture starts. The previous four-frame loop and separate deadline could freeze the preview during longer opens. The social runtime now follows the same managed operation while it runs, checks the selected page for settlement and refreshes screenshots through sign-in verification. Only the parent job deadline applies to the whole preview. [Long opening fixtures](../../tests/continuous-opening.test.ts) exercise the lifecycle. A login wall, an unexpected origin or unavailable visual evidence can prevent a preview without changing the tab result. No frames go to SQLite, logs or a model. The prior opening contract remains available without progress events. [Regression fixtures](../../tests/account-opening.test.ts) cover receipt matching, local and managed opens, preview failures and cancellation. Build and formatting checks passed. Live and automated verification remain paused.

**0.6 Dashboard · Profile identity.** Rendering the workspace name, nickname and public ID as separate accounts repeated the same platform logo three times. The Dashboard now groups those values under one logo and labels the secondary fields in both languages. The [renderer regression](../../tests/dashboard-identity.ts) checks the saved profile row. Automated execution remains paused by request.

**0.6 Dashboard · Saved profile visibility.** The Dashboard used jobs and watches alone, leaving saved profiles invisible until a monitor existed. The social runtime now supplies the same accepted SQLite observations to the Dashboard and Account Center. The Dashboard shows profile totals independently from reach and opens the corresponding account. [Regression fixtures](../../tests/dashboard-profiles.test.ts) cover workspace, binding, URL and review isolation. A read-only local query confirmed a matching saved profile with all four counts. The desktop build and formatting checks passed. Automated regression execution remains paused by request.

[Account Center](account-center.md) covers name-only setup, platform page presets, DSphere navigation and the Douyin profile review flow. Automated verification remains paused by request.

**0.6 Accounts · DSphere sign-in evidence.** The Accounts session reader and automation sync used flat flags. DSphere returns a session descriptor with site-specific states, so even positive Douyin evidence became “Sign-in needed”. The social runtime must match the instance, session kind, Work account ID and site. Only an explicit sign-in requirement means signed out. A shared default session with no unique identity match displays “Browser signed in”. Opening a tab alone changes no authentication state. Recheck on entering Accounts, returning from DSphere and after opening a platform. Store the result separately from browser bindings so a Work status check cannot create a new local binding. The additive cache ignores legacy flags and can be dropped on rollback without losing bindings. [Regression coverage](../../tests/account-session.test.ts) uses sanitized fixtures. Automated tests remain paused by request.

**0.6 Accounts · Open in DSphere.** The Accounts list offers Open for bound rows, binding for unbound rows and no opening while sync is pending. The social runtime queues the action on the selected instance and rechecks the SQLite binding before dispatch. Work links require a live identity and permission check before a single managed open. Browser-only links open the directory home in the bound instance's default session, which may be shared by several local accounts. Leave the tab open for manual use. An offline instance, changed binding or missing page receipt must never cause a fallback to another browser, instance or account. Opening a tab grants no publishing authority. The separate read of DSphere session evidence updates the badge.

The Work port gains the typed open effect, which requires an idempotency key and excludes automatic retries. The shared job type identifies opens separately. Both extensions are additive. No database migration is required. Removing the action and port extension restores the prior behavior. See [account opening coverage](../../tests/account-open.test.ts).

**0.6 Add account drawer.** The Accounts renderer inherited a 360 px list limit and left unused space above the footer. The platform step and its scrolling list must fill the remaining drawer height, keeping search and actions visible. A back arrow on the details step returns to the picker. Reselecting the same platform keeps both fields. Existing accounts retain their fixed platform. The [drawer regression](../../tests/account-picker-layout.mjs) covers these behaviors in the local Electron smoke fixture. Automated verification is paused by request.

**0.6 content chat menu.** The desktop composer owns a single selector for the agent or saved LLM profile, model and reasoning level. Local agents offer discovered models, the agent default and custom IDs. Show a level step only for models that report levels. A saved profile already specifies a model. Back and dismissal must preserve the active choice. Attachments and messages must use the same completed selection and restore it from the existing chat session. The change is confined to the renderer and leaves execution, storage and publishing permissions unchanged.

See [direct local agents in 0.6](FS-001-T10.md) for current compatibility. For the current operations-first publishing and monitoring automation build (schema 5), see [FS-001-T10](FS-001-T10.md). For 0.5, see [local agent workflows](FS-001-T08.md) and [automatic browser setup](FS-001-T09.md). See [right-side drawers](FS-001-T05.md), [Agents & models and profile editing](FS-001-T06.md) and [background agent discovery](FS-001-T07.md) for earlier interface milestones. This page preserves the 0.1 baseline. See [0.2 publishing, monitoring and Work sync](social-implementation.md) and [0.3 platform workflows](channels.md) for intermediate builds.

The first local workflow runs on macOS Apple silicon. Windows x64 has a local build awaiting a Windows run. The two screenshots below come from the built desktop renderer with disposable data. The [interactive design study](studio.html) continues to simulate later features.

| Make a cover and a title clip | Reopen the saved draft and export |
|---|---|
| ![Desktop media designer](desktop/media.png) | ![Studio after relaunch](desktop/studio.png) |

## What works

- A brand workspace owns its local accounts, drafts, account versions, media and model profiles. English and Simplified Chinese share the same data. Change language from the status bar.
- Add accounts from the local directory of 60 platforms. A local entry carries no login authority. Save a source draft, make independent account versions, inspect history, attach files and add calendar reminders. Media supports file import, PNG covers and short WebM title clips in three aspect ratios.
- Review an exact revision and choose a destination through a native folder picker. The app verifies staged files before renaming the folder. The result contains UTF-8 Markdown, a JSON manifest with the revision and optional target, and numbered attachments. It contains user content and may identify the target account. Export creates no social action.
- Model setup uses a 20-provider directory and custom HTTPS profiles. The app can send text using supported Responses, Messages and Chat Completions formats after confirmation. Provider credentials use Electron safeStorage with encrypted files under the user profile. No live key or paid request was used for verification. Availability, provider compatibility, costs and OS vault behavior still require real-environment checks.
- The local agent page scans for 47 catalog entries and variants using paths and available package metadata. A version can be unknown. Discovery never executes a candidate.
- Browser setup locates a supported installed dsphere-agent 2.1.11 connector, checks its binary against the [pinned build descriptors](../../src/features/setup/connector-build.json) and requests the DSphere instance list over stdio MCP. A missing or unrecognized build leaves local editing available.
- Accounts includes a separate Work Portal flow for comparing and linking existing records. It permits a local remark, a pull or an explicitly confirmed remark push. After an uncertain write the app blocks duplicate pushes and reads the remote state on preview. A persistent mismatch stays blocked for investigation. This is a limited integration with fixture coverage. It does not create remote accounts, copy credentials, authorize a social identity or collect social activity.

## Change ownership and persistence

One implementer integrated the following scopes in the original local workspace. No Git baseline, independent reviewer, merge or release is recorded.

| Class and owner | Implementation |
|---|---|
| Core · desktop runtime | [Dispatch](../../src/main/runtime/core/dispatch.ts) validates a versioned request and checks a static operation. [Operations](../../src/main/runtime/core/operation.ts) validate inputs and active workspace. Window lifetime and deadline signals reach cancellable adapters. |
| Declaration and composition · runtime maintainer | [Seven registered feature groups](../../src/main/runtime/composition/index.ts) own schemas and behavior. [Bridge types](../../src/shared/api.ts) derive inputs and results from those declarations. Duplicate keys fail registration. |
| UI and shell · desktop maintainer | [Renderer](../../src/renderer/src/main.tsx) → [isolated preload](../../src/preload/index.ts) → [main-frame IPC and native dialogs](../../src/main/index.ts) → dispatch. The app loads local production assets. No backend service is required. |
| Feature · Studio | [Workspaces](../../src/features/workspaces/index.ts), [Studio](../../src/features/studio/index.ts), [media](../../src/features/media/index.ts) and [delivery](../../src/features/delivery/index.ts) own local changes, optimistic revision checks, storage readback and separate export. |
| Feature · integration experiments | [Setup](../../src/features/setup/index.ts), [providers](../../src/features/providers/index.ts) and [Work](../../src/features/work/index.ts) add operations through registration without feature-specific dispatch branches. |
| Derived output · integrator | Electron Vite embeds the catalogs and a source build marker. The [desktop workflow](../../.github/workflows/desktop.yml) defines validation on macOS and Windows. Generated bundles and local packages stay ignored. |

[SQLite](../../src/main/runtime/core/storage.ts) is shared infrastructure because every feature must agree on workspace isolation and durable revisions. The application user data directory holds `workspace.sqlite` with WAL and foreign keys, plus a separate `vault` directory. The database contains plaintext drafts and media. Schema 1 establishes workspaces and content. Schema 2 adds Work links. Unknown versions are refused. Back up the full profile with the application closed before upgrades. For rollback close the app and restore the previous profile and matching build together. There is no downgrade migration. Never replay an uncertain external operation from a restored profile.

## Verification on macOS arm64

Run from the project root with Node 22.23.5, pnpm 12.21.0 and Electron 44.7.0. No standing test accounts or credentials are needed for local tests.

```sh
pnpm install --registry=https://registry.npmjs.org --frozen-lockfile
pnpm lint
pnpm test
pnpm smoke
FREESOCIAL_INTERACTION=1 pnpm smoke
pnpm exec electron-builder --mac --arm64 --dir --publish never
pnpm smoke:packaged
pnpm exec electron-builder --win --x64 --dir --publish never -c.win.signExecutable=false
```

- All 11 [tests](../../tests) passed after type checking and production compilation. Checks include a built UI with a local DOM harness, bilingual input, platform search, account versions, two independent database connections, a refused write, schema migration, cancellation, stale export, persistence, media bytes, provider consent, registry rejection and Work conflict recovery. The provider and Work tests use test doubles.
- The native smoke test checks isolation, preload, production file loading and workspace identity across two launches. The optional interaction path uses the tested English macOS layout at a 1440-point window width. It enters bilingual text, saves, renders both media formats, reopens and verifies exported text and file signatures. It supplies a disposable export directory in place of a user-selected path. It does not test an IME composition session or every screen size.
- With a connected test browser, `FREESOCIAL_INTERACTION=1 FREESOCIAL_CHECK_DSPHERE=1 pnpm smoke` exercised the desktop connection button through the production connector. One online instance was detected. The check records only status and count. It opens no websites.
- The unpacked macOS application launched twice against an isolated profile and restored the same workspace. The host intermittently logged an Electron helper resource permission warning. The sandbox, preload and persistence checks passed. Node also reported its experimental SQLite warning.
- Local build marker `1d32301e7e42`. Both packages contained all compiled output files and identical `app.asar` SHA-256 `0d3f82484bb3246ce719643552f6c2eb51b9315657892fa59cb9b70ce9e0ad0e`. The Windows x64 executable was inspected and the ZIP passed `unzip -tq`. Archive SHA-256 was `9cce4755805ae0af874cda346af0b208e48dadb603bf9d7aee545beb3ea1688f`. These are local unsigned artifacts. No Windows machine or hosted CI run was available.

## Defects and verification gaps

- Setup owner · The standalone connector initially missed the online browser because the user temporary directory was absent from the child environment. Discovery must use the same local runtime. [Environment regression](../../tests/connector-discovery.test.ts) checks selective forwarding. A fresh connector check and the native button both found one instance.
- Work owner · An unknown remote platform could inherit the selected local identity. [Platform regression](../../tests/work-platform.test.ts) initially failed with a missing rejection. The UI and runtime now require one recognized platform match and reject generic aliases, unknown apps and a different platform. Preview and apply tests pass.

| Gate | Status and remaining work |
|---|---|
| G0 | PASS for local implementation. The starting workspace contained design material and a working agreement. No production changes, live account edits or distribution were requested. |
| G1–G2 | PASS for the first local workflow against the existing brief, T01 contract and architecture. Later integration and pilot decisions remain open. |
| G3 | BLOCKED for independent review. Local composition, schema, type, formatting, build and focused tests passed. |
| G4 | BLOCKED for both-platform and live integration acceptance. Mac desktop and discovery evidence above is scoped. A controlled DSphere publisher, test organization, provider access and Windows execution are still needed. |
| G5 | BLOCKED for full integration. Local combined checks passed. No hosted matrix run or independent review has occurred. |
| G6 | NOT APPLICABLE to this private build. Distribution requires authorization, dependency and [asset review](../../NOTICE.md), signing and release checks. |
| G7 | PASS for local handoff only. Temporary profiles were removed. Source, records and reproducible commands remain available. |

Next, verify the local workflow on Windows and reserve a controlled DSphere fixture before implementing the first selected-engine publishing path. Automatic local agent execution, social scraping, publication receipts, scheduled delivery, trend collection, post metrics and comments remain outside this build. Every future social operation must use DSphere Browser through dsphere-agent MCP. A selected agent or LLM must drive each publication.
