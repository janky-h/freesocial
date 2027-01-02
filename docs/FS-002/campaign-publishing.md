# FS-002 • Campaign publishing · brief and design 1.0

[Product PRD](product.md) · [Implementation record](implementation.md)

Baseline `8ba0ef9`. Classification: defect repair and completion of FS-002-03 and FS-002-04. The project owner accepted the recommendation to connect campaigns to publishing. Live platform drafts, public posts, paid model runs, commits and release need separate authorization.

## Defects

| Evidence | Cause | Violated invariant | Owner |
|---|---|---|---|
| "Stage for DSphere review" opened the queue drawer with only the accounts filled in | `Campaigns.tsx` discarded the staged revisions and `delivery.approveBatch` rewrote chat content after approval | Approval binds the exact reviewed per-account revision (FS-002-03) | Campaigns, Social |
| A Douyin, Xiaohongshu or Weixin version without media showed as compliant | `lintContent` checks text only and the editor had no media control | Readiness includes media count and format (PRD 4.3) | Campaigns |
| Staging twice produced two documents for one version | `campaign.stageBatch` inserted a new random document on every call | One version cannot be published twice | Campaigns |
| `last_delivery_id` was never written | No operation connected campaigns to deliveries | Campaigns record their delivery outcome | Campaigns |
| Blocking Brand Playbook rules did not apply to `delivery.approve` or `delivery.approveBatch` | Only `campaign.stageBatch` ran the check | Compliance runs before any approval | Social, Playbook |
| AI adaptation asked to "Generate a reply draft", previewed 600 characters and silently cut long output | `campaign.adapt` reused the reply purpose and truncated results | The operator sees what is sent, and generated copy is never silently altered | Campaigns |

## User flow

1. **Start.** Queue post, the sidebar action, the New menu and Publish in content chat open the same drawer. The operator picks a chat session, its artifacts, target accounts, per-account covers and default mode, engine and time. The drawer creates a campaign and opens it. Nothing is sent to an engine or browser at this step. A blank campaign can be started from the same drawer.
2. **Prepare.** Each account card shows its copy, media, engine, mode, planned time and every blocking or warning issue in the UI language. The edit drawer attaches library media or imports a file, shows character counts and checks changes while typing. AI adaptation is available for one account or for all untouched accounts, after one confirmation that shows the full material being sent.
3. **Review.** One review drawer lists each eligible account with the exact text, media, engine, mode, DSphere instance and time. The operator can exclude accounts, change engine, mode and time, and stagger the rollout. Accounts that are unbound, offline, missing an engine or blocked by checks cannot be selected. Permission is required and resets when anything changes.
4. **Approve.** One trusted confirmation lists every selected post with its complete text, media, engine, mode and time. Declining creates nothing and returns to the review drawer.
5. **Follow.** Publish Queue shows progress. Each campaign card shows the linked delivery state and opens that job. The job drawer links back to the campaign.

Manual-only platforms (X, LinkedIn and platforms without automated publishing) keep a separate export action.

## Interface states

Empty campaign list, campaign without accounts, blocked, ready, ready with warnings, source updated, unbound account, offline browser, unavailable engine, scheduled, running, sign-in required, unconfirmed, published, saved as platform draft, stopped before submission, canceled, load failure and declined confirmation. All states are in English and Simplified Chinese, with platform and engine logos beside names.

## Acceptance

| ID | Given | When | Then |
|---|---|---|---|
| CP-01 | A version for a platform that requires media | It is listed or staged without valid media | It is blocked with a media issue and cannot be approved |
| CP-02 | A reviewed version | The operator approves it | The confirmation and the delivery contain exactly that title, body, media, engine, mode and time, and the campaign records the delivery |
| CP-03 | The same version | It is staged or approved again, including concurrently | The same document is reused and a second delivery is refused while one is pending, unconfirmed or published |
| CP-04 | A version edited after review opened | Approval is requested | The request is refused as stale and no delivery exists |
| CP-05 | Several selected accounts, one with an unavailable engine | Approval is requested | No delivery is created. The ready accounts can be approved on their own |
| CP-06 | A blocking Brand Playbook rule | Any approval operation receives matching copy | It is refused before delivery |
| CP-07 | A content chat session | The operator continues from the queue drawer | A campaign holds the selected copy and platform-appropriate media. No engine or browser is called |
| CP-08 | A declined confirmation or a failed adaptation | The operation ends | No delivery is created and saved copy is unchanged |
| CP-09 | A saved platform draft | The operator switches to public publishing | The same copy can be approved once for publication. An identical second draft is refused |

## Design

Entry `Campaigns.tsx` / `CampaignReview.tsx` → `campaign.approve` → fingerprint, readiness, compliance, lock and binding checks → trusted confirmation → recheck → one SQLite transaction for revisions, deliveries and campaign links → existing per-instance queue and `deliver` → receipt in SQLite → `campaign.list`.

- **Stable document.** Each version owns one document whose ID equals the version ID. Unchanged copy reuses the latest revision. Changed copy adds a revision. `brief.save` and `delivery.approve` refuse documents owned by a campaign version, so the campaign checks cannot be bypassed.
- **Shared approval path.** The validation, insertion and dispatch inside `delivery.approve` move into functions in `src/features/social` used by both operations. Campaign deliveries have no legacy `batch_id`, so media rules stay strict at dispatch. The confirmation already covers immediate posts, so no second prompt appears.
- **All or nothing.** Every selected target is validated before confirmation. All deliveries are recorded together or not at all. Execution outcomes stay independent per account.
- **Locks.** Pending, unconfirmed and published versions cannot be edited or approved again. A campaign with a pending delivery cannot be deleted. Stopped and canceled deliveries release the lock.
- **Compliance.** Blocking rules apply at approval and again after confirmation. As the PRD requires, later rule edits do not alter approved deliveries.
- **Copy.** Initial and generated copy keeps its full length. Over-limit copy is flagged for the operator. Chat Markdown is converted to plain text when the campaign is created, because the publisher types text verbatim.
- **Media.** Chat media is copied into the workspace library once per distinct file and assigned per platform. Video platforms receive one video, Weixin one cover, Xiaohongshu up to nine images.
- **Compatibility.** No schema change. `delivery.approveBatch` remains registered for existing callers and regression coverage, now with the compliance check. The desktop UI no longer calls it. Reverting the change leaves recorded deliveries in place.

Change footprint: feature code in `campaigns`, `social`, `playbook`, `content` and `studio`; shared publishing rules and confirmation types; confirmation formatting in `src/main/confirm.ts`; renderer views. Core dispatch, queue and storage are unchanged.

## Verification

Status: implemented and locally verified on macOS arm64 from baseline `8ba0ef9`, build `3c94184d0ec6`. Not released.

| Cases | Evidence |
|---|---|
| CP-01 | [campaign-media-required.test.ts](../../tests/campaign-media-required.test.ts) |
| CP-02 to CP-05, CP-07 to CP-09 | [campaign-publish.test.ts](../../tests/campaign-publish.test.ts), [campaign-stable-document.test.ts](../../tests/campaign-stable-document.test.ts), [campaign-adapt-review.test.ts](../../tests/campaign-adapt-review.test.ts) |
| CP-06 | [delivery-compliance.test.ts](../../tests/delivery-compliance.test.ts) |
| Full flow in the built UI | [campaign-renderer.test.ts](../../tests/campaign-renderer.test.ts) |

- `campaign-media-required`, `campaign-stable-document`, `delivery-compliance` and `campaign-adapt-review` failed on the baseline and pass now. The discarded-revision and missing-link defects have no baseline run because `campaign.approve` did not exist. `campaign-publish` and `campaign-renderer` cover them.
- `pnpm build` (includes typecheck), `pnpm lint`, `pnpm exec tsx --test --test-concurrency=4 tests/*.test.ts` (189 passed), `pnpm smoke` (two isolated launches) and `git diff --check` passed.
- A temporary Electron harness loaded the same build against the real runtime with simulated engine and DSphere responses. It went from Queue post through media import, review, confirmation and a verified job, then back to the campaign.
- An immediate job stopped while waiting in the per-instance queue is marked blocked, so the scheduler cannot start it later.

## Gaps

- No live platform draft or public post, and no paid model run. `pnpm run smoke:social` was not run because `FREESOCIAL_LOCAL_MODEL_URL` was unset, and the DSphere test profile is still pending.
- Windows execution, dark theme review of the new screens and independent review are pending. The built-UI test covers the full flow in English and the published state in Simplified Chinese.
- The default blocking rules (`全网第一`, `国家级`, `加我微信`) now apply to every approval on the platforms they name.
- Disclosure rules keep their earlier behavior and flag copy that contains the phrase. The PRD describes required disclosure phrases, so the intended meaning needs an owner decision.
- Documents staged before this change have random IDs and are not linked to their versions.
