# FS-003 · Daily operations pilot

[Plan](plan.md) · [Acceptance cases](acceptance.md) · [Desktop record](../FS-001/implementation.md)

Local implementation against `8d06ffb`. The owner has not approved a rollout. The measurements below use isolated fixtures. No public posts or replies were sent.

## What changed

1. **Analytics** owns B1 and B2. A sample of 42 was counted at four future offsets and as its own comparison because the query anchored on the first reading and included the subject. [The checkpoint regression](../../tests/checkpoint-eligibility.test.ts) failed on the old result and passes with a latest-only reading. A caller could also supply the string `dsphere-agent` and insert a benchmark. [The provenance regression](../../tests/benchmark-provenance.test.ts) failed on that insertion. Public dispatch no longer exposes the operation. Legacy rows remain in SQLite, excluded from measured totals. New benchmark collection stays disabled.
2. **Desktop** owns B3. A second process opened another window for the same disposable profile before the change. [The process smoke](../../scripts/instance-smoke.mjs) now passes. Electron takes ownership before opening SQLite or starting the scheduler, restores a hidden owner on second launch and allows independent profiles. Shutdown stops new work, with a bounded drain. Recovery distinguishes preparation from an attempt that may already have sent. This addresses the missing guard. The cause of the original lingering process remains unknown.
3. **Social** owns the receipt, browser reads and reply verification. A verified delivery links to its scoped watch in the same transaction. A pending reply records its target and digest before sending and temporarily retains the text locally for verification. Reopen the thread and select **Verify only** after an uncertain send. The check cannot click Send. If the original effect remains unknown, leave it unresolved. A verified reply with a failed local read flag can be marked read separately.
4. **Analytics and Campaigns** keep the approved version, pillar and media format with the delivery. The comparison uses 5–20 earlier eligible posts of the same account, format, platform, metric and elapsed window. Counts of zero are meaningful. Unobserved counts remain blank. The Analytics view and Markdown review use the same calculation.
5. **Playbooks** implements a read-only Morning briefing. Choose accounts, an engine and an optional confirmed profile read. Scheduling requires tray mode and explicit consent. The run has a 15-minute budget, uses the configured IANA date and skips missed days. A partial run keeps successful steps. Resume only retries incomplete work. Run once replaces the current plan for that workspace. Summarize saved data uses local rules. No routine approves a delivery or reply.
6. **Inbox and Campaigns** open the targeted comment, allow an editable FAQ draft and carry up to five saved questions into a campaign. Each citation binds the workspace, post, account, comment and source text. The first implementation lost these identifiers at handoff. [The citation regression](../../tests/campaign-citations.test.ts) caught the missing reference. The runtime now validates sources on creation, before approval and again while committing the approved jobs. If a source has disappeared or changed, review the current questions and create a new campaign.

## Checkpoint policy

Enable capture per account in Posts with the selected engine. This can incur model fees. The time basis is the verified receipt. There is no inferred publication time. Old posts without a trusted anchor keep latest-only results. Each window includes its start and excludes its end.

| Since verification | Collect until | Example outcome |
|---|---|---|
| 2 hours | 2 hours 30 minutes | Reuse an eligible saved manual refresh. |
| 24 hours | 26 hours | A reading at 26 hours falls outside this window. |
| 72 hours | 78 hours | A missed window stays empty after sleep. |
| 7 days | 7 days 6 hours | A future sample cannot fill a current cell. |

The earliest matching saved sample wins, with sample ID breaking ties. The runtime checks the receipt, brand, account, binding, instance, URL, source and revision. Existing watch intervals are preserved. Due deliveries take priority. A transient read can retry once inside the window. A changed binding or engine needs review.

## Recovery and workspace copies

**Keep the copy private.** Both the migration backup and portable data contain unencrypted personal content. Use a protected local folder. The internal schema 5 backup is a full SQLite snapshot next to the original, with a unique `.before-v6-` suffix. Schema 6 adds the pilot tables. Older schema 5 writers refuse version 6. Stop dispatch and reconcile uncertain outcomes before repair. Prefer forward repair. Resuming from an old snapshot could repeat a public action.

1. In Settings open **Export or restore**. Inspect sizes and counts, then choose a private destination. Export creates a `FreeSocial-copy-…` folder with a manifest, JSON data and separate media.
2. Select that copy to restore. Validation checks version, digests, counts, workspace ownership and media before moving the staged profile into place. The original profile stays active. Use only copies you trust. Checksums detect corruption and provide no proof of authorship.
3. To inspect the result, launch the FreeSocial executable with `--user-data-dir="<absolute path to FreeSocial-profile-…>"`. There is no in-app profile switch. Check content and media before re-establishing account links or approving work. Historical post readings are archived separately and the viewer lists the latest 100.

The portable copy includes one brand, account labels and identifiers, documents and revisions, assets and metadata, campaigns and variants, and post metric history. Content can contain names, quotes and links. It omits live bindings, credentials, grants, execution state, schedules, comments as separate records, citation relationships, profile history, trend history, chat history and diagnostics. A restored draft needs fresh review. Limits are 48 MiB for the JSON payload, 2 MiB for the manifest, 48 MiB per asset and 5,000 assets.

## Acceptance evidence

| Case | Observed on local fixtures | Remaining evidence |
|---|---|---|
| A01–02 | B1 and B2 now pass independently. [Bilingual exports](../../tests/fs002-analytics-playbooks.test.ts) separate platform metrics and legacy benchmarks. | No live benchmark reader enabled. |
| A03 | Real Electron second launch, hidden-window restore, independent directory, exit and relaunch passed. [Mock browser workflow](../../tests/automation-workflows.test.ts) interrupted a reply, reopened the database and verified without sending again. | Native tray interaction and power loss during a real process shutdown on both systems. |
| A04–06 | [Checkpoint fixtures](../../tests/pilot-checkpoints.test.ts) exercise simulated elapsed time, reuse, sleep, scopes, engine changes, approval attribution and offline report readback. The saved interval survives. SQLite records a comment against its own watch. | Real platform timing, simultaneous refresh under sustained load and the full multi-brand pilot. |
| A07–08 | [Briefing recovery](../../tests/briefing-recovery.test.ts) retains two successful accounts when another fails. Restart, resume, revocation and New York spring and autumn transitions are covered. Browser and engine responses are simulated. | Live sign-in expiry, preview behavior and sustained tray runs. |
| A09 | Dashboard routes to exact jobs, threads and paused profile schedules. [Account schedule](../../tests/scheduled-account-sync.test.ts) produces an attention item on identity change and removes it when disabled. Dashboard remembers scroll and focus on return. | Keyboard, locale change, changed targets and filter restoration across every route still need desktop checks. |
| A10 | Citation loss during approval blocks dispatch and leaves the delivery table empty. [Campaign tests](../../tests/campaign-publish.test.ts) exercise revision and destination guards. | Operator review of citation explanations and restored draft behavior. |
| A11 | [Workspace copy](../../tests/workspace-copy.test.ts) verifies isolation, media corruption rejection and authority removal. [Storage](../../tests/storage.test.ts) verifies v1 and v5 upgrade paths and a separate v5 snapshot. | Interrupting an upgrade or restore at each filesystem step, Windows restore and full archive review. |
| A12 | Controlled test doubles exercise delivery, readback, gates and export. The packaging smoke reopens saved workspace data in a disposable profile. | Controlled DSphere test publisher, per-platform capability matrix and live read-only checks. |

## Local build and gates

G0–G2 use the [pilot design](acceptance.md) and existing owner boundaries. Feature code owns the policies. Runtime changes cover exclusive ownership, cancellation, bounded shutdown and schema compatibility. Preload and IPC continue to dispatch typed operations. No approval rules for brand disclosures changed.

G3–G5 were exercised on a frozen copy of the shared checkout, including concurrent video work. The commands below used project-local binaries. Fixture databases and Electron profiles were temporary. The production workspace was left untouched.

Build `264ece1ba47c` on macOS 27.2 arm64, Node 22.23. The build identifier was checked in the main bundle. Main SHA-256 `cc6ba6924b3867a94b4c063a29d21f46230461c1f0301e7d0e6de63c11354ac0`. Renderer SHA-256 `76a395b30941776ea5cf0a533e24a82e24ac7d9bf02694386c5f53ffdd567268`.

| Command | Result |
|---|---|
| `prettier --check src tests scripts electron.vite.config.ts`, `tsc --noEmit`, `electron-vite build`, `git diff --check` | Passed. |
| `tsx --test --test-concurrency=4 tests/*.test.ts` | 214 passed, zero skipped. |
| `node scripts/smoke.mjs` and `node scripts/instance-smoke.mjs` | Passed startup, persistence, profile ownership and relaunch. |
| `FREESOCIAL_INTERACTION=1 node scripts/smoke.mjs` | Passed renderer IPC save, media persistence, restart and UTF-8 export readback. The former coordinate-dependent export check was replaced. Native editor key interaction is still unverified. |
| `electron-builder --dir` and `node scripts/packaged-smoke.mjs` | Unsigned macOS app started and reopened the disposable workspace. An earlier run logged a macOS sandbox warning. The final run passed. |

English and Simplified Chinese report fixtures passed. The full screen-size, theme, scaling, locale and keyboard matrix is outstanding. The controlled social smoke requires a configured local test engine and an authorized disposable destination. No live platform, paid model, real account, Windows, signing or notarization tests were run. G6 independent review and G7 release approval remain open.

The shared checkout also passed `pnpm lint`, `pnpm build`, `pnpm smoke` and `FREESOCIAL_INTERACTION=1 pnpm smoke` with the same source identifier. The hashes above identify the isolated build. The checkout build embeds different dependency paths. A repeat of the process smoke timed out waiting for the window's show event. The test now checks that the window was hidden, that the second launch exited cleanly, that the owner received the launch event and that the window became visible and unminimized. Three consecutive checkout runs passed. The exact reason for the single timeout remains unconfirmed.

After the verified build, concurrent video changes introduced new formatting warnings in `src/features/video/store.ts`, `src/features/video/storyboard.ts`, `src/shared/video.ts` and the video messages in `src/renderer/src/state.ts`. The final checkout-wide lint rerun failed on those edits. The other 48 files in the pilot check passed formatting and `git diff --check` passed. Recheck the integrated revision before release.
