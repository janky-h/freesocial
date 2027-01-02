# FS-003 · Daily operations pilot

**Plan 1.0** · [Implementation and pilot evidence](implementation.md) · Based on `8d06ffb` · Windows 11 x64 and macOS Apple Silicon

[Previous requirements](../FS-002/product.md) · [Campaign publishing](../FS-002/campaign-publishing.md) · [Technical design and acceptance tests](acceptance.md) · [Desktop gates](../engineering-standards/adoption.md)

## The outcome

A creator opens FreeSocial in the morning, sees which accounts were checked and which need help, resolves an uncertain delivery, reviews a suggested reply and decides what to publish next. They can trace every figure to a saved reading and every public action to their approval.

Deliver one reliable daily routine across several brands. Start with the accuracy of saved results and recovery after interruption. Then connect the existing Dashboard, Playbooks, Posts, Inbox and Campaigns. Target a controlled pilot in **6–8 engineering weeks** with one desktop engineer. This estimate excludes waits for test accounts, Windows hardware, independent review and distribution credentials.

### Why this comes next

The [FS-002 implementation](../FS-002/implementation.md) already provides campaigns, posting slots, assets, analytics, triage and playbook screens. The following gaps affect decisions an operator makes every day.

| Evidence at the baseline | Operator impact | First action |
|---|---|---|
| One fresh sample of 42 views produced 42 at +2h, +24h, +72h and +7d. Its own value also became the median. | A new post appears to have a week of history. | Correct checkpoint eligibility and comparisons before automating collection. |
| An offline fixture supplied the source label and saved a benchmark row without a browser read. | A benchmark can appear measured without supporting evidence. | Close the direct observation write path and mark old rows without evidence as unverified. |
| Two desktop processes held the same workspace database during a restart. One lingered after quit. | Multiple schedulers may compete for work. Duplicate delivery has not been established. | Enforce a single owner per data directory and test shutdown and recovery. |
| Morning Briefing checks browser readiness, runs local triage and summarizes SQLite. The scheduler has no due source for playbooks. | A completed briefing can still contain yesterday's figures. | Make each read explicit, bounded and independently recoverable. |
| Dashboard actions route to a page, while campaign pillar counts describe production volume. | Finding a specific issue or comparing campaign outcomes still takes manual work. | Link to the exact item and attach measured results to verified versions. |

[Reproduction notes and source locations](acceptance.md#baseline-checks) distinguish observed behavior from proposed work.

## Pilot walkthrough

1. **Dashboard → Morning briefing.** The operator selects accounts, read scope and engine in a right drawer. Show the last successful read, estimated work, recurring consent and potential model cost. Start with **Run once**. Scheduling is opt-in.
2. **Watch progress.** Show one row per account, current step, elapsed time and a live preview of the selected verified DSphere tab when available. If one account needs sign-in, keep its last saved values with their age and finish the other accounts. Show exactly which reads succeeded, failed or were skipped.
3. **Needs You → Resolve.** Open the specific uncertain delivery, paused account or unread comment. A delivery with an unknown outcome offers read-only verification. A comment opens the original thread with the matching brand FAQ and editable draft. Neither route submits automatically.
4. **Posts → Campaign results.** Compare each verified version at the same elapsed time after publication. Show the source, observation time and missing reason. A Weixin read and a Douyin view stay separate. Select a cell to inspect the underlying post.
5. **Use in next campaign.** Carry a selected finding or recurring audience question into a new campaign draft with citations. Preserve the current approval path for each destination. Manual destinations remain export-only.

**Example.** A test brand has three accounts. Douyin returns 42 views, Weixin shows zero reads and Xiaohongshu requires sign-in. The briefing says “2 of 3 accounts refreshed”. It shows 42 views, 0 reads and the last Xiaohongshu sample with its age. The operator can resume just that account. A future checkpoint remains empty.

## Work sequence

Estimates are engineering days, including tests and documentation. The desktop maintainer integrates each increment. Role names below identify responsibility, even if one engineer fills several roles. No concurrent writers are assumed.

| Order | Work and owner | Days | Depends on | Exit demonstration |
|---|---|---:|---|---|
| 01 | **First patch — truthful analytics.** Analytics owner fixes false checkpoint values, self-comparison and unsupported benchmark writes. | 3–4 | Baseline fixtures | A single new reading creates zero future measurements. Unverified benchmarks stay out of reports. |
| 02 | **One running workspace.** Desktop owner handles second launch, tray focus, clean shutdown and interrupted jobs. | 3–4 | 01 | Launch twice, close, restart and recover a simulated lost receipt without repeating a write. |
| 03 | **Post checkpoints.** Social and scheduler owners add opt-in reads at +2h and +24h, then +72h and +7d using the same policy. | 5–6 | 01–02 | A simulated week includes sleep, offline time and a binding change. Every displayed point has a qualifying observation. |
| 04 | **Campaign results.** Campaigns and Analytics owners link receipts to versions, add defensible comparisons and update bilingual review exports. | 4–5 | 03 | Two campaigns, two brands and repeated URLs yield only the intended per-account results. |
| 05 | **Morning briefing.** Playbooks owner implements Run once, persisted per-account results, targeted resume and an optional schedule. | 5–7 | 02–03 | A sign-in wall on one account leaves healthy accounts usable. Restart does not rerun completed work. |
| 06 | **Resolve and reuse.** Desktop and Inbox owners add exact navigation, stale states, FAQ review and cited campaign handoff. | 3–4 | 04–05 | Resolve a saved comment, return to the filtered view and create a cited draft in either locale. |
| 07 | **Recovery and acceptance.** Storage and verification owners rehearse safe workspace transfer, package checks and the platform matrix. | 7–10 | 01–06 | Restore into a clean profile with all dispatch disabled. Run the same pilot checklist on both target operating systems. |
| | **Total** | **30–40** | | **Controlled pilot decision** |

**First 10 working days.** Reproduce the two data defects, introduce independent failing regression tests, ship the local readout correction to a test build, prove single-instance recovery and begin the checkpoint scheduler with a simulated clock. Arrange the Windows test machine and permitted DSphere fixture at kickoff. If time is constrained, defer scheduled briefings and the two later checkpoints. Keep data accuracy, manual recovery and cross-platform checks in the first pilot.

## Product boundaries

- **Existing navigation.** Keep daily work on Dashboard. Keep post monitoring in Posts. Use the existing Playbooks page for routine configuration and Settings for app-wide preferences. No separate Monitors screen.
- **Desktop interaction.** Use right drawers for edits and progress, searchable account, platform and engine comboboxes, and horizontal tabs for distinct settings. Keep identity logos, keyboard navigation, focus return, dark and light themes, English and Simplified Chinese. Changing locale must preserve the selected record, original text and approvals.
- **Data.** All external observations come from permitted DSphere Browser page reads through dsphere-agent MCP. Validate and commit to local SQLite before showing fresh results. Work Portal sync remains confined to account management. No model-created metrics or fallback collectors.
- **Actions.** The selected local agent or LLM drives browser actions. A read schedule grants no posting, replying, account switching or paid generation rights. Keep per-version publishing approval and individual reply confirmation. Preserve a manual handoff wherever automation is restricted or unsupported.
- **Recovery.** Always retain drafts and the last verified observation. Keep unknown writes locked until reconciled. A missed read may be recorded as a gap. It never authorizes a repeated external write.

## Proposed decisions for the owner

| Decision | Recommended default | When needed |
|---|---|---|
| First platform coverage | Douyin and Weixin first, then Xiaohongshu and TikTok. Include Facebook where a permitted fixture exists. Exercise X and LinkedIn as manual handoffs. | Before live acceptance |
| Background work | Off by default. Run only while the app or enabled tray process is active. One briefing per selected local day with a 15-minute total budget. | Before task 05 scheduling |
| Brand disclosures | Separate required phrases from prohibited phrases. Preserve existing behavior until the owner confirms migration and reviews existing rules. | Before changing approval rules |
| Benchmark collection | Disable new collection until browser evidence and retention policy are ready. Proposed later default is 90 days for aggregate snapshots, no comment bodies. | Before adding a live collector |
| Media and model cost | Keep offline fixtures and local packaging as defaults. Require explicit provider and spending approval for any paid trial. | Before paid evaluation |

## Pilot scorecard

Use a synthetic workspace with two brands, at least three accounts, one identical post URL across accounts, one sign-in failure and one uncertain delivery. These targets will be evaluated during the pilot.

| Measure | Pass condition |
|---|---|
| Data integrity | Every measured value links to a scoped SQLite sample. Zero future, fabricated, cross-brand or double-counted points. |
| Write safety | Zero duplicate, unapproved or wrong-account submissions across all interruption and restart cases. |
| Daily usability | At least four of five test operators can identify the stale account, resolve a blocked item and prepare a cited campaign draft within ten minutes of active work. Record external waiting time separately. |
| Recovery | Both target systems reopen a migrated profile and restore a clean copy without restarting any approved jobs. |
| Coverage | Every advertised operation has an OS, build, platform and evidence record. Unsupported or unverified operations are explicitly identified. |

**Stop the pilot** on a wrong-account action, repeated submission, cross-brand leak, lost local work or invented metric. Pause the affected capability, retain evidence and restore local editing. The owner separately decides distribution after independent review and packaging checks.

## After the pilot

Prioritize the remaining [FS-002 acceptance cases](../FS-002/product.md) using observed operator friction. The next candidates are calendar rescheduling with renewed approval, a local video cover and safe-zone inspector, complete carousel derivatives, and evidence-backed public benchmark collection. Expand the platform directory's verified operations only after the corresponding checks. Team collaboration, cloud sync and a mobile client remain outside this solo desktop pilot.
