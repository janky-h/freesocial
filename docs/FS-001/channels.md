# FreeSocial 0.3 · Destination workflows

[Task and acceptance](FS-001-T03.md) · [Desktop design](architecture.md) · [Prior integration report](social-implementation.md) · [English guide](../../README.md) · [中文指南](../../README.zh-CN.md)

## Operating limits

FreeSocial uses one Work-linked account, one saved account version, one selected engine and one reviewed public destination per operation. The desktop app runs browser actions exclusively through dsphere-agent MCP in DSphere Browser. The engine chooses a permitted step or stops. FreeSocial checks the account, target, revision and evidence before proceeding. The site must permit the activity. Account ownership alone does not establish permission. No public site compatibility is certified.

| Account | FreeSocial draft validation | Identity and public receipt | Trend starting point |
|---|---|---|---|
| Douyin | One MP4 or MOV and up to 1,000 caption characters | Profile identifier after `/user/` and a `/video/{id}` permalink | Hot list |
| TikTok | One MP4 or MOV and up to 2,200 caption characters | Handle and `/@{handle}/video/{id}` | Explore |
| Facebook | Up to 63,206 characters with optional media, at most four JPEG or PNG images or one MP4 or MOV | Profile slug and `/{slug}/posts/{id}` | Watch |
| Xiaohongshu | Title up to 20 characters, body up to 1,000 and 1–9 JPEG or PNG images | Identifier after `/user/profile/` and an `/explore/{id}` note | Explore |
| Weixin Official Accounts | Title up to 64 characters, body up to 20,000 and one JPEG or PNG cover | Public profile identifier from the author link or a labeled account identity and a short `/s/{id}` article address | Official Accounts console |
| X and LinkedIn | Export the reviewed draft and open the destination manually in DSphere Browser | No automatic publication or receipt | Copy the discovery address for a manual check |

The limits above belong to this client. Sites may impose additional limits. This build imports individual files up to 48 MiB. The WebM title clip designer cannot supply the required MP4 or MOV file. The Weixin path handles plain article text with a cover. It does not perform rich-text formatting, inline image placement or separate distribution confirmations. Editors requiring other controls, multi-step cover dialogs, extra confirmation, challenge pages or unexpected redirects stop the run.

The live runtime blocks X and LinkedIn before opening a browser. See the [X automation rules](https://help.x.com/en/rules-and-policies/x-automation) and [LinkedIn prohibited software guidance](https://www.linkedin.com/help/linkedin/answer/a1341543). FreeSocial offers no alternate posting API. Check applicable authorization before enabling any data collection, including [Meta’s restrictions on automated collection](https://about.fb.com/news/2021/04/how-we-combat-scraping/).

## Using the desktop client

1. Open **Accounts** and check the DSphere instance in **Work Portal**. Import the matching Work account or link a local account. Enter its public identifier without the full page URL. Login information stays in DSphere. Resolve outstanding account changes before attempting a post.
2. Create an account version in **Studio**. Attach the required media. In **Review delivery**, check the destination, title where applicable, body length, visibility and selected engine. Check the linked browser and confirm automation permission. Schedule only while the workspace can stay open with changes saved.
3. An immediate attempt requests approval again before submission. Scheduled approvals apply to the reviewed revision at the scheduled time. The app reserves the attempt in SQLite before a single submit click. A verified result requires the post address, author, body, applicable title and media evidence. A creator console may provide a unique public permalink which the selected engine can inspect in a second read-only task.
4. **Published posts** shows the receipt and starts a monitor with automatic refresh off. After an uncertain result, inspect the account in DSphere and paste the exact public permalink for **Verify only**. Never retry a post whose outcome is unknown. A post can be live even when the site withholds receipt evidence.
5. Use **Monitor post** to track an existing public post. Use the full public address without tracking parameters, fragments or private console values. Use **Trends → Watch trends** to inspect a discovery source. If necessary, provide a few words from one visible record. Only a recognized trending list qualifies. Some discovery pages or regions do not display one. A manual check is then required.
6. Choose the monitoring engine, one-time, hourly or daily checks and an optional exact like threshold. Collection uses the DSphere wizard for up to 20 visible records per sample. Login walls, missing controls and collection failures can pause recurring checks. Refresh again after fixing the issue. Approve the schedule again to resume recurring checks.

## Evidence and storage

The [channel definitions](../../src/shared/channels.ts) supply entry addresses, permitted controls, file and length rules. The [desktop operations](../../src/features/social/index.ts) resolve identities and permissions, run the scheduler and save results. [Page checks](../../src/features/social/page.ts), [publishing](../../src/features/social/publish.ts) and [monitoring](../../src/features/social/monitor.ts) share the [pinned MCP connection](../../src/features/setup/connector.ts). The [desktop UI](../../src/renderer/src/Social.tsx) reads local history. Social observations never come from the model or Work Portal.

The existing SQLite schema stores exact counters separately from optional compact labels in the sample JSON. A reported zero stays zero. An absent or conflicting count remains unavailable. A rounded number such as 1.2万 stays as displayed and cannot trigger a numeric alert. The history view compares adjacent exact counts and shows up to 30 samples and 100 saved comments. Identical author, comment and time triples are deduplicated within a watch. A site that changes relative timestamps may cause duplicates. A partial sample can retain useful counters even when no comments are available.

## Local verification

Run `pnpm lint`, `pnpm test` and `pnpm smoke`. For an isolated integration run, start one DSphere Browser instance, install the pinned connector, provide FFmpeg on the path and serve a local Chat Completions model named `local-test`. The [fixture runner](../../scripts/social-live.mjs) supports a comma-separated subset or all seven profiles. The following example uses a local test endpoint.

```sh
FREESOCIAL_LOCAL_MODEL_URL=http://127.0.0.1:38127/v1 FREESOCIAL_CHANNELS=all pnpm run smoke:social
```

The harness binds disposable pages to loopback, supplies synthetic Work records and restricts approvals to that origin. It checks approved bytes for uploads, the submitted text and applicable title, a unique public-style receipt, collection of five topics and five comments, 120 reads, zero likes, persistence after restart and duplicate prevention. The fixtures exercise address and editor variations using simplified forms. They do not reproduce public site layouts, signed-in accounts, region-specific controls or platform permissions. The X and LinkedIn cases exercise loopback data only. Independent tests enforce the production prohibition.

The desktop integrator owns the changes above. No core migration is required. Before rollback, pause recurring jobs, reconcile uncertain submissions, quit the application and preserve a matching copy of the complete workspace profile and application. Do not restore an older queue over a newer posting history.

### Verification record

| Check | Local result |
|---|---|
| Compiled app and automated suite | 30 passes with no skips. Includes production URL checks, restricted destinations, selected-engine actions, account changes, ambiguous delivery, nested replies, Chinese counters, branded desktop source selection, consent reset, SQLite and Work integration tests. Formatting checks passed. |
| Seven private fixture cases | All seven passed in one sequential run with a selected local Qwen2.5 0.5B model and the 2.1.11 connector. The run used the adapters during development, before the final checks on bylines, nested replies and trend regions. |
| Final build with Chinese table headings | The Xiaohongshu fixture passed a second time, including image upload, title, body, engagement, comments, topics and reopened history. [Published posts](desktop/channel-published.png) and [Trends](desktop/channel-trends.png) show the native desktop window with that disposable data. |
| macOS arm64 | Desktop edit, save, restart, media creation and UTF-8 export passed. The locally packaged app launched and retained an isolated workspace on restart. |
| Windows x64 | Unpacked and zipped locally. ZIP integrity passed. The packaged application archive matches macOS. Windows execution remains unverified. |

Both packages contain an application archive with SHA-256 digest `8c4a6a95314c2ca470346e0f65898b44003ece094b4f534bde0c9021702b18a7`. The macOS ZIP passed its integrity check with digest `00640b8d9a25f53259655306b3cb219364c832566d4c77f4346af6bf5915eb30`. The Windows ZIP digest is `b0ea91008f6e1f540f41ee8df1faca1be5eaac956ed95be31234664699aa500a`. No app was signed for distribution, notarized, uploaded or released.

The remaining acceptance work requires authorized test accounts on the actual sites, review of current page layouts and permitted actions, a real Work organization, and a Windows run. A successful fixture does not establish production compatibility. The hosted provider and CLI paths were not used in the private browser run.
