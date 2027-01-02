# FS-001 • Delivery plan

**Working estimate**   21–29 engineering weeks for a private pilot with one experienced desktop engineer, part-time product/design review, test access to both operating systems and at least one suitable creative provider per modality. These are sequential effort ranges, not committed dates. They exclude third-party permissions, public distribution review, and the long tail of platform and agent integrations. Re-estimate after the first two milestones using actual delivery data. The initial range includes publishing controls, monitoring, Work sync and localization. Re-estimate catalog and logo review after the M0 inventory.

**Confirmed decisions**   A solo operator manages multiple brands on one computer. All automated website operations run via dsphere-agent MCP in DSphere Browser. Each publication requires a selected agent or LLM driving DSphere Browser through dsphere-agent MCP. Where eligibility or execution is blocked, offer a separate manual export. DSphere Browser scraping is the sole source for external social data. Local SQLite owns durable state and collected history. Social platform APIs and analytics imports are excluded. Pilot requirements include read-only post monitoring, two-way DSphere Work Portal account sync, manual account creation, the offline platform directory, consistent account and engine logos, and English and Simplified Chinese UI. The eventual open-source target is MIT. Implementation has started with [FS-001-T01 and separate integration experiments](implementation.md). The [second build](social-implementation.md) implements a controlled publishing and monitoring path. Milestones below describe the full pilot.

## Pilot sequence

| Milestone | Work and dependency | Exit demonstration | Owner · acceptance IDs |
|---|---|---|---|
| M0 · 1 week | Confirm target OS versions and hardware. Review the [product](product.md) and [architecture](architecture.md). Define a synthetic brand, approved DSphere test environment, provider test plan and dependency policy. | Document exact first-slice contract, user permissions and test data. Record browser and agent isolation blockers by platform. | Product and technical owners · G0–G2 |
| M1 · 2–3 weeks | Build a desktop shell, isolated bridge, one typed runtime operation, versioned local SQLite migrations and persistence, workspace selector, source editor and local export. Include offline account creation, the directory and shared identity components. Establish build identity and both OS jobs. | Create two brands, write a bilingual draft, restart, recover only the intended version, export and open the result offline on each OS. | Desktop and Studio · 01, 04, 11, 21–22 |
| M2 · 2–3 weeks | Establish browser and execution boundaries early. Connect verified local MCP, inspect instances, bind a fixture, prepare a synthetic draft. Test local agent restrictions separately. | Demonstrate disconnect, ambiguous account, expired binding, pause, safe status check after response loss, and absence of an alternate browser path. No production posts. | Integration and runtime · 06, 08 |
| M3 · 2–3 weeks | Add agent and model logo resolution, local inventory, custom executable profile, first two structured adapters, a custom text endpoint, OS secret storage, prompt scope, streaming and stop controls. Depends on execution controls in M2. | Generate the same brief with a selected compatible local agent and a separately configured model. Revoke access and show a blocked run. | Agents and providers · 02, 03, 23 |
| M4 · 3–4 weeks | Implement article editor, source links, five destination formats, independent revisions, asset library, one image engine, one video engine and a local render/export path. | Produce an article, edited cover and short subtitled video. Compare five variants. Replace one file, cancel a second render and prove previous exports still open. | Studio and media · 04, 05, 11 |
| M5 · 3–4 weeks | Add batch review, exact approvals, durable scheduler, manual package checklists, run history and per-operation DSphere eligibility and per-post publishing engine bindings. Integrate M2, M3 and M4. | Drive two fixture posts with different selected engines, including one scheduled job. Verify the MCP receipts and exact accounts. Block a third when its engine is unavailable. Reconcile a lost response without a duplicate. Validate sleep and DST. | Delivery and destination owners · 06–09, 14–15 |
| M6 · 2 weeks | Add DSphere trend scraping, SQLite observation history, source-linked ideas, watchlist model, bounded DSphere collection on the fixture and Today. Assess potential live reads independently. | Compare two windows, inspect citations and turn a selected observation into a brief. Preserve partial data and source age after interruption. | Trends · 10, early 13 |
| M6a · 2–3 weeks | Add an inline Work Portal preview to Accounts, with pull, reviewed push, trusted record creation and conflict resolution. Depends on M2. | Verify two-way sync in a controlled organization. Test lost replies, revoked access, relinking, repeated sync and no credential transfer. | Account owner · 17 |
| M6b · 2 weeks | Integrate verified per-post engine routing with the published-post monitor, read-only schedules, comment coverage and committed SQLite history. Depends on M5 and account bindings. | Compare article and video samples, deduplicate comments, check unread state, interrupt and resume a watch. | Delivery and insights · 14–16, 19–20 |
| M6c · 1–2 weeks | Start bilingual catalogs in M1. Complete translation and native menu, accessibility, IME and layout testing here. | English and Simplified Chinese survive switching and restart on both platforms with draft and identity unchanged. | Desktop and localization · 18 |
| M7 · 1–2 weeks | Package and test the combined pilot on clean OS profiles. Check accessibility, privacy, migrations, backups, asset recovery, uninstall, update and license inventory. | Run every P0 acceptance case and publish a private capability matrix with gaps. Unsupported routes stay manual. No release without separate authority. | Integrator and verification owner · all P0 |

Agent support work continues until every catalog entry has a documented result per OS. M3 proves a subset. A provider that cannot run under the required restrictions remains available through manual prompt and output exchange. Do not describe pilot coverage as universal.

## First implementation unit • FS-001-T01

**Outcome**   A user writes a campaign brief in a brand workspace, closes the app, resumes the exact draft, then exports one human-readable package with no credentials. This proves the architecture at a real storage boundary before adding external dependencies.

| Step | Scope and contract | Evidence to collect |
|---|---|---|
| 1 | Desktop maintainer sets reproducible package versions, workspace scripts, native build targets and a revision marker. | Clean build from lockfile on Windows and macOS. Record commands and working directories in [adoption](../engineering-standards/adoption.md). |
| 2 | Runtime maintainer introduces static registration, schema validation, identity context, optimistic revisions and one event stream. | Fixture registered through production composition, rejected duplicate, malformed and unauthorized calls, nested payload round trip. |
| 3 | Workspace and Studio owners implement workspace.create, brief.save, brief.read and export.prepare. The input includes workspace, brief and expected revision. Storage assigns the next revision transactionally. | Two windows writing the same revision cannot lose content. Wrong brand access denied. A failed disk write cannot display Saved. |
| 4 | Renderer owner adds workspace selector, campaign title, body, save state, conflict comparison and export destination chooser. No agents, browser calls, scheduler or telemetry in this slice. | Keyboard-only edit, IME input, cancel close, forced restart and export to paths with spaces and Chinese characters. |
| 5 | Integration owner verifies a packaged run and checks the resulting directory independently. | Reopen the Markdown and manifest, compare content and revision with persisted state. Verify export contains no secret, absolute local path, pending job or external action. |

**Change classes**   New core for typed dispatch and revision checks, feature declarations and behavior for workspaces and Studio, explicit composition, generated metadata, shell adapters and consumer UI. This is the initial contract with no stored legacy clients. Reject incompatible versions. A follow-up exporter under the same contract must require only its module, tests, registration and relevant UI. Stop for review if that requires central behavioral branching.

**Out of scope for T01**   Browser sessions, media generation, actual social accounts, background execution and distribution. Keep the agent and DSphere feasibility tasks separate from the first storage demonstration.

## Device setup gates

The [three setup pages](setup.md) are part of pilot scope. Re-estimate integration effort after the M0 directory and OS compatibility review.

- M1 packages offline metadata and validates IDs, URLs, logo references, source provenance, locale coverage and regional endpoint templates.
- M2 owns acceptance 26. Exercise missing browser, stopped browser, disconnected browser, unavailable discovery, missing connector, one instance and multiple instances. Verify that a failed check cannot trigger an install or a browser substitution.
- M3 owns acceptance 24–25. Check alias deduplication, explicit path selection, unknown versions, cancellation and unsupported OS states. Test a provider that requires a workspace, change the region and confirm the old key is inaccessible. Recheck the selected model and protocol before allowing a real job.
- M7 checks official links and successor products again, replaces provisional identity artwork where approved, and runs both OS walkthroughs in both languages.

## Account and engine display tests

- M0 and M1 validate each directory entry, search by name, alias and host in both locales, and check the optional Account Center URL and logo together. Save multiple accounts offline. Reject only duplicate scoped identifiers. Restart and confirm the same unverified accounts are available to Studio.
- M2 and M6a exercise explicit binding, identity mismatch, matching Work records, cancellation and unlinked local edits. A local save must produce zero browser or Work calls.
- M3 through M7 test known, custom, renamed, missing and removed agents and models. Inspect unselected menu options, selected values, task defaults, run history, approvals, receipts, comments, sync and notification details. Require the correct adjacent logo and a single accessible identity at normal and increased scaling on each OS.
- Before public distribution, check each site's home URL, regional conventions, logo provenance and permitted use. Review brand requirements separately from the code license. Document directory coverage separately from verified browser operations.

## Mandatory data tests

Exercise the [SQLite design](data.md) on both desktop builds. Match a permitted DSphere page to its stored observations, restart offline and compare the actual UI with SQLite. Inject a duplicate page, missing counters, a changed account, stale revision, full disk and interrupted writer. Confirm that access restrictions, readback, crash recovery and checkpoint handling preserve the last verified history. Test backup and restore with media chunks and verify that no credentials or reusable publishing approvals are restored.

## Mandatory publishing tests

Run the following against the approved synthetic publisher on both operating systems before enabling any publishing action. Include one controlled local agent and one tool-capable custom LLM. The test authority must cover any external provider or test effect.

- Prove that each submit maps to exactly one approved post, selected engine run, tool decision, dsphere-agent MCP operation, DSphere Browser binding and matching remote readback. Repeat for a scheduled post, mixed batch, thread and resume.
- Disconnect the engine and MCP independently. Change the browser instance, account, content and selected engine after approval. Attempt dispatch without a live engine decision. Each case must prevent submission until resolved. No route may call a social API or silently choose another engine.
- Interrupt a submit after remote acceptance. Expect read-only reconciliation and one remote post. Verify that exports, draft saves, reminders and operator reports never increment verified publications.

## Operation qualification

Each target starts with five independent entries for read, draft, publish, schedule and reply. Media upload has its own precondition. Test account types, regions, locales and OS combinations separately. Store status, approved use, policy source and review date, test evidence, supported versions, last successful verification, responsible maintainer and expiration. Re-evaluate on changed policy, browser contract, identity or site UI.

1. **Local only.** Ship a reviewed template, validation, portable export, reminder and manual completion record.
2. **Candidate.** Confirm that the specific use is permitted. Establish a controlled test account and define success and cancellation before connecting.
3. **Verified read.** Verify identity and bounded source capture. Compare visible results with stored evidence. Reading never grants writes.
4. **Verified draft.** Check account match, staged upload consent, draft-only boundary and readback. Verify a change of account cancels the flow.
5. **Verified external action.** Require explicit test authorization and a controlled target. Exercise approval, remote confirmation, lost response and recovery. Release only the proven action. Disable it on drift without losing local work.

The first DSphere end-to-end proof uses a controlled test publisher. No live social platform is presumed eligible. For manual-only sites offer content export. Report live metrics as unavailable. When permitted, show retained SQLite history with its original collection time. A suggested time is a local reminder. Never display it as a remote schedule.

## Beyond the pilot

- **Daily operations.** Add permitted inbox reads, response drafts, review and moderation actions, recurring watches, analytics with separate metric definitions, campaign comparisons and editorial reports. Gate against acceptance 12–13. Generate reports only from locally committed DSphere observations.
- **Worldwide expansion.** Add format packs and localization in small groups. Select the next destinations from actual usage. Each pack needs representative language, account, media and error fixtures. Include RTL and multi-time-zone tests. Keep a visible matrix of unavailable operations.
- **Creative breadth.** Add more local agents, inference protocols, image and video providers, brand templates, translation glossaries, audio processing, reusable storyboards and accessible exports. Track detection, launch, isolation and rich-session support separately.
- **Open source.** Prepare the public repository from reviewed original material after the owner authorizes release. Identify copyright holder and year, add the MIT license text, retain necessary third-party notices, document external prerequisites, and review redistribution of media tools, codecs, fonts, UI assets, model weights and native binaries individually. Keep DSphere and user agents separately installed unless redistribution is explicitly cleared. Include contribution guidance, security reporting, reproducible setup, sample fixtures and a supported-operation matrix.

## Risks and release gates

| Risk | Preventive check | Stop or recovery |
|---|---|---|
| Site change, permission loss or wrong account | Fresh binding and allowed operation, confirmation of final identity and exact version | Disable that action. Pause affected jobs. Preserve manual materials. |
| Accepted action followed by crash | Durable intent, fault injection before and after each step, unique approval keys | Read-only reconciliation. No resubmit while unresolved. |
| Local agent can independently browse | Exercise real restrictions on Windows and macOS, including inherited tools | Block managed launch for that adapter. Offer manual exchange. |
| Provider cost or data leakage | Synthetic connectivity tests, workspace routing, opt-in transmission, per-run budget | Freeze ambiguous charges and revoke affected profile. No automatic provider switch. |
| Large asset or incompatible native dependency | Low disk, corrupt output, long path, architecture, signing and package tests | Keep originals. Disable incompatible engine. Restore last verified build if storage compatibility permits. |
| Update interrupts job or storage migration | Drain, snapshot, reopen, compare counts and test older reader refusal | Disable dispatch and reconcile. Use compatible restore or forward repair. |

For Windows start validation with Windows 11 x64. For macOS start with Apple Silicon. These are proposed test targets. Verify minimum OS, Intel Mac and Windows ARM64 support against Electron, media tools and DSphere before advertising them. Exercise installer upgrades, high DPI, keyboard shortcuts, key store denial, sleep/wake, time zone change, clean uninstall and preservation of user work.

Release progression is local prototype → internal build → controlled pilot → opt-in beta → public release. Check the loaded artifact digest, platform signatures and macOS notarization, migration compatibility, rollback strategy and approval at each relevant gate. Inspect locally measured completion rates by operation, pauses, unknown results, duplicate reports, failed saves, wrong targets and recovery times. Any confirmed duplicate, unauthorized action, cross-brand leak or data loss stops the affected rollout. A disabled capability must not strand local drafts.

## Decision register

| Decision | Current position | Owner and deadline |
|---|---|---|
| Audience, browser channel and fallback | Confirmed by project owner. One local operator, several brands, DSphere only, manual elsewhere. | Reopen only on a product change |
| Local background behavior | Proposed opt-in tray process. Fully closed or sleeping means no local sending. | Product owner before scheduler design freeze in M5 |
| First OS support floor and test machines | Proposed initial targets above. Additional architectures unverified. | Desktop maintainer before M1 packaging |
| Browser fixture, identities and permitted effects | Pending. No live social access assumed. | Integration owner before M2 runtime work |
| Provider choices, permitted data and spend | Pending. Default to synthetic fixtures and no spend. | Product owner before live M3–M4 trials |
| Retention, distribution, signing and copyright | Proposed defaults in design. MIT intended for original project work. | Project and release owners before pilot data collection or distribution, as applicable |

Use the [gate record](../engineering-standards/adoption.md) for each task. Keep implementation, runtime verification, integration and release decisions separate.
