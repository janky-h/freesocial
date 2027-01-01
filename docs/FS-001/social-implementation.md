# FreeSocial 0.2 desktop integration report

This versioned record covers 0.2. See [0.3 destination workflows](channels.md) for current support and verification.

[First build](implementation.md) · [Acceptance criteria](product.md) · [Architecture](architecture.md) · [Delivery plan](delivery.md)

The desktop client now has a controlled publishing route, trend and post monitors, Work Portal account management, and a local scheduling queue. Verification used a private loopback publisher, a local model and DSphere Browser. No real social account or Work organization was used.

| Published posts | Trends |
|---|---|
| ![Verified local submission and sample](desktop/published.png) | ![Five collected topics and draft shortcuts](desktop/trends.png) |

## Operator workflow

1. Start DSphere Browser and check its connection. In Accounts, select the browser instance for the intended Work environment. Read the roster, import an existing account with its public social handle, or compare a local account against a specific Work record. The current organization is determined by the selected DSphere environment.
2. To create a Work record from a local entry, find the matching authorized Work application and review the prefills. Enter any private values only in the trusted DSphere form. Reopen the status action for an outstanding operation. If a response is lost, inspect the roster before doing anything else. FreeSocial retains an unresolved creation lock. A matched existing record can be linked after review.
3. To reconcile existing records, compare both names and remarks. Choose the Work values, edit the local values and push the reviewed changes, keep the edits local, or cancel. Only changed fields enter the patch. The app reads the remote account again before writing and verifies the result. An unknown outcome blocks a second push. Public handles, secrets, cookies, media, engine settings and monitoring preferences stay outside this exchange. Unlinking leaves the remote account intact.
4. Choose an account version and open Review delivery. Check the public body and attachments. The title remains local. Confirm permission and select the publishing engine separately from the writing engine. The scheduling time uses the current computer’s timezone. An empty schedule means an immediate attempt with another prompt before the submit action.
5. Check Published posts after the run. A verified permalink starts a manual monitor. For an uncertain result, provide the exact post URL for a read-only check. A blocked pre-submit job may be reviewed again. Posting, reacting and replying are unavailable from monitoring controls.
6. To collect existing posts or trends, choose the approved source and engine, refresh interval and optional like threshold. Supply words from one visible record if DSphere needs a sample. Select a previous sample to inspect changes. A dash means unavailable. A measured zero remains zero. The comments panel includes local read flags and the latest 100 saved comments. Each refresh requests at most 20 rows. A failed refresh keeps history and pauses recurrence. Approve the source again to resume. Today shows unread counts, threshold flags and delivery issues.

## Coverage

| Area | Boundaries in this build |
|---|---|
| Publishing | Two experimental public-composer profiles target mastodon.social and bsky.app. They require a matching managed session, an identifiable active profile, public visibility, a unique empty editor and a unique submission button. The limits are 500 and 300 Unicode code points respectively, with at most four attachments. Browser and site restrictions can reduce these limits. A different layout, authentication wall or ambiguous identity stops the run. No live site compatibility is certified. |
| Monitoring | The two publishing profiles plus [read-only URL patterns](../../src/shared/sources.ts) for TikTok, Douyin, Facebook, Instagram, YouTube, Xiaohongshu and Threads. These are candidate routes for authorized accounts. They require matching origin, a supported address and usable page evidence. The post reader requires a uniquely attributable article. Missing labels, localized abbreviations, dynamically loaded comments and site-specific video layouts can limit results. The adapters do not promise every metric on every site. |
| Other destinations | Manual export remains available, including for X and LinkedIn. An export cannot produce a verified post. No social API, standalone web driver or alternate browser participates. |
| Engines | Configured text providers must return valid structured decisions. Keyless local Chat Completions is limited to an explicit 127.0.0.1 port and /v1 base. The local agent path accepts one detected Claude Code executable with bare mode and configured API access. The selected CLI receives a prompt on standard input in a temporary workspace with its tools disabled. No other CLI is launched. This adapter and hosted providers still need authorized live tests. |
| Scheduling | Open active workspace only. The queue checks every 30 seconds when idle with drafts saved. A changed draft, binding, engine or permission blocks execution. An overdue publishing attempt is refused at 30 minutes. Recurring reads are opt-in and advance from the last refresh. No system background daemon. |
| Work Portal | Shared name and remark, explicit per-account import, pairing, pull, push, local unlink and trusted creation. No silent roster merge or remote deletion. Work application names must match a known platform. Public handle confirmation is separate. This integration was tested against controlled responses only. |

## Implementation and recovery

The desktop maintainer owns the [native confirmations](../../src/main/index.ts), IPC cancellation, and [pinned MCP connector](../../src/features/setup/connector.ts). The integration owner owns the [registered operations](../../src/features/social/index.ts), [bounded engine](../../src/features/social/engine.ts), [browser evidence checks](../../src/features/social/browser.ts) and [Work features](../../src/features/work/index.ts). The [renderer](../../src/renderer/src/Social.tsx) presents approvals, readback and history. Feature contracts are derived from the registry. The same implementer integrated all changes.

- The engine may choose an eligible browser action or stop. The runtime limits each task to eight decisions. It binds the chosen operation to observed targets and revisions. Model output cannot specify an arbitrary URL, executable, page script, replacement content or additional effect. Calls disclose the public handle, destination and relevant control information to the chosen engine. Provider fees may apply.
- Approval binds the exact revision, account mapping, selected engine configuration, instance and due time. During submission the runtime changes the durable state to uncertain before issuing a single click with the delivery key. An address, matching author, text and expected attachment count are required to mark the receipt verified. The workflow never treats a model response alone as evidence. Upload staging files are removed after the attempt. A crash before a click can leave a preparing job that must be canceled explicitly.
- A verified publication enters local history. Browser observations go through SQLite before the dashboard reads them. Each sample carries source URL, revision, timestamp, browser instance, engine reference, coverage, metrics and rows. Repeated comments use a digest of author, text and displayed time. Two identical comments with the same timestamp can merge. A change in displayed relative time can create another entry.
- [Migration 3](../../src/features/social/schema.ts) adds Work reconciliation, delivery, monitor, sample and comment state. Existing links require a fresh comparison and save to establish the new binding. Back up the full profile before upgrade with FreeSocial closed. Roll back by restoring the prior application and matching profile together. Reconcile outstanding external effects manually before resuming any job. A restored database cannot reverse a remote action.

## Verification

The final macOS arm64 build marker is `a4781f7f7a88`. Node 22.23.5, pnpm 12.21.0, Electron 44.7.0 and dsphere-agent 2.1.11 were used. Both package archives contained every file from the compiled production output.

| Check | Outcome |
|---|---|
| Frozen install, `pnpm lint`, `pnpm test` | Passed. Type checking, production build and 18 tests, including separate SQLite connections, migration, built renderer, credential boundaries, stale approvals, uncertain click recovery, disabled accounts, Work creation status, comment deduplication and wizard cleanup. |
| `FREESOCIAL_INTERACTION=1 pnpm smoke` | Passed. Bilingual draft, native save, PNG and WebM creation, restart and exact export readback. |
| `pnpm run smoke:social` with the local model | Passed in 79.2 seconds. The model selected the allowed actions, DSphere staged and uploaded the PNG, entered the text and submitted once. The private server checked the exact image bytes and text. The runtime verified the returned post and saved its permalink. DSphere read 120 reads, zero likes, two shares, five comments and five trends. After reopening SQLite the test checked the samples and duplicate guard. Screenshots show that same database in the built Electron window. |
| macOS arm64 directory package | `pnpm exec electron-builder --mac --arm64 --dir --publish never` and `pnpm smoke:packaged` passed. Two launches, same isolated workspace. |
| Windows x64 directory package | `pnpm exec electron-builder --win --x64 --dir --publish never -c.win.signExecutable=false` passed. ZIP integrity passed. Windows execution and hosted CI remain unverified. |

The [test harness](../../scripts/social-live.mjs) supplies an isolated profile, synthetic Work read responses, approvals limited to the disposable publisher and a loopback destination. The real engine adapter, production MCP transport, DSphere page controls, collection wizard and SQLite code run through the registered commands. The test uses no managed social account. Native confirmation dialogs and live sign-in remain separate acceptance tasks. Closing the test removes the temporary publisher and profile. No saved browser workflow was requested.

To reproduce, use one online DSphere instance and a local Chat Completions server with structured output. The run used [Qwen2.5 0.5B Instruct GGUF](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/tree/main) Q4_K_M served locally under the alias `local-test`. The temporary model server was stopped and its downloaded weights removed. No model is bundled.

```sh
pnpm build
FREESOCIAL_LOCAL_MODEL_URL=http://127.0.0.1:38127/v1 FREESOCIAL_LOCAL_MODEL=local-test pnpm run smoke:social
```

The two local packages have identical `app.asar` SHA-256 `69134cc6ef64cfc0825cf06b910261c0c743bfcad6aa11a4c971fa400dc015dc`. The unsigned Windows ZIP SHA-256 is `1efedf87cd3e038d9338ed8921fd2e39682dff8e28ce97a9d0e28ad8d1e3e503`.

## Repairs and gates

- The first unanchored wizard could stop without a source and hold a fixture page. DSphere can omit repeated rows from sanitized HTML. The [collection regression](../../tests/collection.test.ts) checks the sample lookup, wizard-owned collection and cancellation before task finish. The final browser check found zero test publisher tabs. Only disposable pages were closed.
- A new revision initially escaped the uncertain-submission lock. The [delivery regression](../../tests/social.test.ts) failed before the fix. A second unique index now guards the entire document while an operation is scheduled, preparing or uncertain. Read-only verification survived restart without a second click.
- The small model declined an underspecified attachment choice. The test stopped before posting. The adapter now identifies the operator-approved media types and the eligible control. A new disposable run exercised the full upload path. A stop decision remains binding.
- G0–G2 pass for the private workflow defined by FS-001. G3 and G5 have passing local evidence and await independent review and the hosted matrix. G4 passes for the controlled Mac fixture only. Public platform acceptance, Windows execution and trusted Work organization testing are outstanding. G6 remains outside scope. G7 records local handoff. No commit, distribution or release occurred.
