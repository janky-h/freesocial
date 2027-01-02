# FS-003 · Technical design and pilot checks

**Design 1.0** · [Implementation and pilot evidence](implementation.md) · [Delivery plan](plan.md) · [Desktop architecture](../FS-001/architecture.md) · [Data contract](../FS-001/data.md) · [FS-002 requirements](../FS-002/product.md)

## Baseline checks

The following observations are from `8d06ffb`. Only the first two were exercised for this plan. Both used a temporary SQLite database from [the test fixture](../../tests/support.ts) through a local `pnpm exec tsx -e` probe. The fixture disallows unexpected browser and agent calls and removes the database afterward. These observations describe existing behavior. See the [implementation record](implementation.md) for checks run since this baseline.

| ID | How to reproduce or inspect | Cause, invariant and owner |
|---|---|---|
| B1 | Create one brand, one Douyin account and one post watch. Insert one sample at the current time with 42 views. Call `analytics.overview` for 30 days. All four post and median cells were 42. | [Analytics](../../src/features/analytics/index.ts) anchors to the first reading, admits earlier samples without a lower bound and includes the featured watch in its peers. Each checkpoint must represent an eligible observation. Analytics owns the fix. |
| B2 | Add a benchmark in that fixture. Pass nine views and the literal source label `dsphere-agent` to `analytics.recordBenchmarkPost`. One row was saved without opening a browser. | [Analytics](../../src/features/analytics/index.ts) checks a supplied label. The trusted collector must establish provenance. Analytics and Social own the boundary. |
| B3 | During a prior restart two processes held the same SQLite file. Inspect [startup and quit](../../src/main/index.ts) and [scheduler ownership](../../src/main/runtime/core/scheduler.ts). Reproduce on isolated profiles before assigning a cause to the lingering process. | No explicit single-instance guard was found at startup. One local profile needs one writer and one scheduling process. Desktop owns the lifecycle. |
| B4 | Inspect [receipt and due dispatch](../../src/features/social/index.ts), [playbooks](../../src/features/analytics/index.ts) and [Dashboard](../../src/renderer/src/Dashboard.tsx). A verified post creates a watch with interval zero. Morning Briefing uses saved results. Resolve uses a page destination. | The pilot needs explicit timed reads, per-account outcomes and exact record selection. Social, Playbooks and Desktop own these additions. |

## Technical decisions by work package

### 01 · Protect the readout first

**Feature and declaration changes.** Add independent regression files for B1 and B2 and demonstrate both failures before fixing them. For existing records with no trustworthy time anchor, keep the latest observed count with its timestamp. Hide unsupported checkpoint figures immediately. Apply the same rule in the dashboard, analytics and exported reports.

Remove caller-supplied metric writes from public dispatch. A future benchmark read accepts an approved target reference. Social validates the actual browser observation and stores its provenance before Analytics can use it. Preserve existing rows with insufficient evidence separately for review. Never promote them by matching a source string. Review the existing [benchmark tests](../../tests/fs002-analytics-playbooks.test.ts) and add a case with a valid-looking label and no captured evidence.

### 02 · Own one local workspace

**Core change justified by shared scheduler and SQLite ownership.** Acquire the profile lock before opening the database or starting the scheduler. A second launch focuses the first window, including from tray. Distinct temporary data directories remain independent. On quit, stop new work, preserve dirty-draft prompts, drain or cancel bounded reads, reconcile pending writes and close the connector and database. Instrument start, lock, drain and exit with durations and error codes only.

Preserve existing atomic delivery claims. For both posts and replies, record the immutable target, approved revision or reply digest and attempt ID before the external effect. Persist the receipt before reporting success. On restart, interrupted attempts without evidence remain unresolved. Offer read-only verification on the exact account and thread. If the platform cannot verify it, keep it unresolved. No automatic resubmission. A confirmed reply followed by a failed read-status save offers only local repair.

### 03 · Collect meaningful checkpoints

**Social feature, storage and scheduler composition.** Reuse the current verified receipt, post watch, browser queue and post metric reader. The operator explicitly enables read checkpoints per account and selects the engine. A publication approval alone does not enable monitoring.

1. In the receipt transaction, link the workspace, account, binding revision, verified post reference, delivery, exact campaign variant revision if known, and time basis. Prefer a validated publication timestamp. If unavailable, show “since verification” with the receipt timestamp and compare only against that same basis. A delayed reconciliation must never invent a publication time. Old posts without either anchor remain latest-only.
2. Create one durable checkpoint per scoped post, anchor and offset. Use UTC instants for elapsed time. Proposed windows start at the target and end 30 minutes later for +2h, two hours later for +24h and six hours later for +72h and +7d. Keep intervals half-open. Show the actual capture time beside every reading.
3. Extend the existing due-work lookup and `social.due` path together. Atomically claim each due item. Recheck permission, engine, binding and instance. Reuse an eligible committed sample from a manual refresh or recurring watch before opening a new tab. Never change an operator's existing watch interval.
4. Serialize per browser instance. Give scheduled deliveries priority and rotate eligible accounts between reads. Retry a transient read at most once within its window. Pause on sign-in or account ambiguity. After sleep, mark expired windows missed, service only the current window and avoid catch-up bursts.
5. Link the accepted sample and its coverage to the checkpoint in SQLite. The earliest eligible reading wins, with a stable ID tie-break. Missing metrics stay unknown. Keep the raw daily history intact. A browser failure or failed commit cannot advance the displayed result.

### 04 · Show outcomes by version

**Analytics feature and desktop UI.** Follow the [campaign document identity](../../src/features/campaigns/links.ts) through the exact delivery revision, verified receipt and watch. Count each scoped remote post once. Retain a snapshot of campaign and pillar attribution at approval so a later edit cannot move historical results. Keep older unlinked documents unattributed until a link can be verified. Exclude drafts, manual exports, unresolved submissions and external benchmarks from verified totals.

Use the same account, platform, format, metric definition, time basis and checkpoint for comparison. Exclude the featured post. Proposed baseline is the median of up to 20 earlier eligible posts with a minimum of five. Display sample size and coverage. Below five show “Insufficient history”. Report measured zero as 0. Never combine reads, views and likes into one score. A latest lifetime count observed this week must not be labeled weekly growth.

### 05–06 · Run a briefing and act on it

**Playbooks, triage, desktop and composition.** Extend the existing playbook run record with a durable run key and per-account step results. Use the same typed operation for manual and scheduled starts. Execute approved account and post reads through existing Social operations. Do not enqueue a second job behind a browser lease held by the same run. Triage only committed comments. Label local rules accurately. A model-assisted step needs a selected engine and approved data scope.

For scheduled runs, key by brand, routine revision and local calendar date in the configured IANA zone. On a repeated hour run once. On a missing hour use the next valid instant that day. Never replay prior days. Honor tray pause, revocation, deadlines and cancellation. Store per-account status, last successful sample, failure reason and a resume cursor. A partial run is distinct from a fresh run. Scheduled work stops before any social write or unapproved charge.

| Surface | Ready | Failure or interruption | Operator action |
|---|---|---|---|
| Dashboard | Last successful read and coverage per account | Offline, partial or stale with age | Open the exact delivery, account, post or comment by typed ID and brand. Revalidate on entry. |
| Briefing drawer | Account rows, engine, current step, temporary preview | Sign-in required, unavailable, canceled or timed out | Resume selected incomplete steps. Preserve successful accounts. |
| Posts and Analytics | Actual capture time, value and sample count | Upcoming, missed, hidden or ineligible | Inspect saved evidence or request an approved current read. Never fill an expired window. |
| Inbox and Campaigns | Source question, saved post, FAQ and draft citations | Missing or changed source | Review the available context and edit. Reconfirm each final reply or destination independently. |

Preserve filter and scroll position on return. For a deleted or moved record, explain the state and return to the originating list. Never select a different account automatically.

### 07 · Rehearse recovery and evaluate the pilot

**Storage, packaging and verification.** Separate an internal pre-migration snapshot from a user-requested portable workspace copy. The copy uses an allowlist for brand content, media, campaigns and permitted history. Show included data and sizes before export. Exclude secrets, browser sessions, live bindings, stored grants, executable jobs, prompts, trace logs and pending dispatches. Verify version, manifest, asset integrity, ownership and row counts in a new isolated profile before activation. Leave the original intact. Restored history is read-only until account links and permissions are explicitly renewed. Every restored schedule starts disabled.

Use versioned additive storage for receipt links, checkpoint state, reply attempts and playbook steps. Test current schema 5, missing optional metadata and interrupted upgrades. Older binaries that cannot respect unresolved attempts must refuse write access. Rollback disables new dispatch first. Prefer forward repair when a remote effect may already exist. Never restore an old snapshot and resume sending blindly.

## Acceptance ledger

Each case needs the actual commit, loaded build, OS, locale, fixture, expected and observed result, local database readback and cleanup outcome. The cases below define the target. The [evidence ledger](implementation.md) records current coverage. For defects, keep a separate regression file per cause and record red then green, or document why the old behavior cannot be exercised safely.

| ID | Exercise | Required evidence | FS-002 coverage |
|---|---|---|---|
| A01 | Repeat B1 with one reading and no anchor. Add one eligible +2h reading. | Latest shows 42. Only +2h becomes measured with an anchor. No self-median or future values in reports. | 09, 10, 12 |
| A02 | Repeat B2 with a literal source label. Load a legacy unverified row. | Public input cannot insert observations. Existing unverified rows stay outside all measured totals. | 11, partial |
| A03 | Start twice, minimize to tray, restart and simulate an interrupted submission. | One writer and scheduler per profile. No repeated publish or reply. Unknown outcome survives restart. | 04, 18 |
| A04 | Advance a fake clock across all four offsets, sleep through one and race a manual refresh. | At most one accepted sample per checkpoint. Missed window remains a gap. No repeated browser read for the same saved result. | 10 |
| A05 | Rebind an account, change engine, hide a count and use the same URL in another brand. | No cross-binding read or silent fallback. Zero stays zero and unavailable stays empty. | 04, 09 |
| A06 | Change a campaign after approval. Compare the weekly export with SQLite after offline reopen. | Correct revision and pillar, separate metric units, matched eligible peer count, no duplicate receipt or secret. | 03, 09, 12 |
| A07 | Pause one of three accounts for sign-in. Restart during the briefing and resume. | Two completed reads retained. Only the incomplete account is eligible for resume. No auto-send, post or approval. | 01, 16 |
| A08 | Exercise daylight saving transitions, a missed day, disabled tray, expired consent and stop. | One run per eligible day at most. No background work after revocation or catch-up flood. | 08, 16, partial |
| A09 | Resolve a risk comment and an uncertain delivery. Switch locale and return. | Exact target, original filters, keyboard focus, localized states and logos. Editing invalidates consent. | 01, 13, 14, 17 |
| A10 | Create a draft from recurring questions. Remove a source and change the account before approval. | Saved citations are scoped. Missing evidence is disclosed. Recheck stops stale approval. | 02, 03, 15 |
| A11 | Export and restore a synthetic profile on each OS. Interrupt import and corrupt one media asset. | Original untouched, bad copy rejected, valid copy readable, no credentials or executable approvals restored. | 18 |
| A12 | Run a controlled mock delivery and readback, then disable one platform capability. | Verified, blocked and manual states match actual evidence. Export stays available without browser dispatch. | 03, 04, 17, 18 |

### Pilot coverage and gates

- **G0–G2.** Confirm the scope and defaults in the [plan](plan.md). Desktop maintainer owns shared contracts. Social owns browser policy and verification. Analytics owns measurement definitions. Record the test identity, approved effects, selected engine and cleanup plan before applicable external checks.
- **G3–G5.** Run `pnpm lint`, `pnpm build`, `pnpm exec tsx --test --test-concurrency=4 tests/*.test.ts`, `pnpm smoke` and `git diff --check` on the integrated revision. Repair or replace the known “Missing export” interaction smoke path and prove export readback. Run `pnpm run pack` and `pnpm smoke:packaged` on both target systems. Check 1280×800 and 1600×1000, scaling, both locales, both themes, keyboard-only operation, tray, quit and restart.
- **DSphere evidence.** Run `pnpm run smoke:social` only with the configured local test engine and authorized disposable publisher. Keep simulated, controlled and live evidence separate. Record read capabilities individually for Douyin, Weixin, Xiaohongshu, TikTok and Facebook. Check identity, profile, posts, comments and each available metric against the displayed page and SQLite. Test X and LinkedIn manual handoff without dispatch. A successful read provides no evidence of write support. No live publishing or replies are included in this plan.
- **G6–G7.** An independent reviewer checks the integrated change and recovery evidence. The owner decides rollout and any exceptions. Record unresolved gaps, disabled capabilities, signing and notarization status separately. Redact identities from screenshots and keep traces free of social content. Update the implementation record and both READMEs as features become available.
