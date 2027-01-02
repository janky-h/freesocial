# FreeSocial • Product brief

**FS-001 · 0.8 · Proposed**   The project owner decides product scope and the desktop maintainer owns implementation. This is the authoritative draft for a new workspace. No remote mirror. See the [interactive design](studio.html), [technical design](architecture.md), [delivery plan](delivery.md) and [verification record](verification.md).

## The daily job

A creator has a field recording, three photos and one idea. By lunch they need a Chinese short video, an English cut, a Facebook Page post, a concise X post and an article for LinkedIn. They need to see which account will receive each version and know exactly what went live. FreeSocial keeps the original brief, source material, variations and evidence together as a **campaign**.

Start with one operator managing multiple brands on one Windows or macOS computer. Each brand has its own accounts, reference material, tone, terminology, prohibitions, language, time zone, approved providers and spending limits. Keep the project usable offline for editing and export. Cloud team roles, live coediting, mobile clients, an ad buying console and a full nonlinear video editor are outside the first release.

### A day in the product

1. **09:00 · Today.** Resolve a paused delivery, scan deadlines in local time and see when each watchlist last ran.
2. **09:10 · Trends.** Select a sourced signal, inspect its market and sample, then turn it into a brief. Without live access, review the last saved DSphere samples with their collection dates. An idea never enters the publishing queue automatically.
3. **09:30 · Studio.** Write a source article with the selected agent. Turn the outline into a shot list, generate or import media, trim and subtitle the cut, then prepare five channel versions. Keep the Chinese wording independent from English edits.
4. **11:00 · Review.** Compare the actual account, media, text, audience, disclosure and delivery method for each destination. Select a publishing agent or LLM for each post. Choose a time. Approve specific versions, or send them back for edits.
5. **16:00 · Calendar.** Follow the results. A platform may accept a draft while another publishes and a third still needs manual work. Each keeps its own state and next action.
6. **Next morning · Inbox and insights.** Triage eligible replies, draft answers, approve individually and compare results against that account's own history. Bring lessons and source links back to the next brief.

Proposed pilot measures on a seeded workspace with configured providers and supplied media: prepare five reviewable variants in 15 minutes of operator time, excluding render waits. In a five-person usability test, at least four should correctly identify the account and delivery method before approval and recover a partial delivery without help. Every published label needs independent evidence. Any duplicate or wrong-account dispatch blocks release.

## Mandatory publishing route

**Every post published from FreeSocial must be driven by the selected agent or LLM through dsphere-agent MCP in DSphere Browser.** This covers Publish now, scheduled delivery, every destination in a batch, each thread entry and any separately authorized repost. The same rule applies to sending a reply. The engine that wrote the draft and the engine that drives publication can differ.

1. Select the target account and publishing engine for each post. A batch picker may apply one choice to selected rows. Show the resolved choice on each row before approval. Never assume that a writing engine has permission to operate a browser.
2. Review the exact copy, media, audience, account, time, publishing engine, DSphere instance and data the engine will receive. Only engines capable of a controlled tool session are eligible. An unselected, offline or incompatible engine disables Publish.
3. The selected engine reads the current page through MCP and requests the browser steps for this approved post. FreeSocial checks each request against the approval. The user can stop before submission. Changing the engine, destination, browser binding or payload requires fresh approval.
4. The result shows the engine, account, time and verified post reference. A draft, platform acceptance or engine success message alone cannot establish publication. An uncertain outcome opens read-only verification and locks resubmission.
5. If the route is blocked, keep the draft and offer a separate export where safe. Do not redirect the publish command to an export, platform API, substitute model or automatic replay. Anything the user does outside FreeSocial stays outside its verified publishing history.

## Coverage is per operation

All destinations get local planning, content creation, translations, assets, calendar reminders and export. A custom destination needs only a name, locale, format and optional limits. Show **Export**, **Prepare draft**, **Publish**, **Read insights** and **Reply** independently for each account. A supported format does not imply permission to automate that site. An untested operation defaults to unavailable with an explanation. Keep the selected route visible before approval. All website automation uses DSphere.

| Launch destination | What Studio produces | Candidate delivery route and conditions |
|---|---|---|
| Douyin 抖音 | Chinese vertical cut, cover, title, subtitles and topic suggestions | Manual package initially. Assess only permitted DSphere creator workflows on an eligible account. Confirm draft persistence separately from publication. |
| TikTok | Localized short video or image set, caption, cover and accessibility review | Manual package initially. Evaluate browser eligibility independently from Douyin. Confirm audience, creator controls and disclosure on the actual account. |
| X | Short post or ordered thread with per-item media and count checks | Manual only. [X automation rules](https://help.x.com/en/rules-and-policies/x-automation) prohibit website scripting. No automated trend pulls, site interactions or posting. |
| Facebook | Page post, link copy and image variants | Manual package initially. Assess a managed Page separately from a personal profile. Require a permitted use case and confirmed Page identity before any browser operation. |
| LinkedIn | Member or organization feed post, article with image and link preview | Manual only. [LinkedIn's restrictions](https://www.linkedin.com/help/linkedin/answer/a1341543) exclude third-party website automation and scraping. |

**Confirmed scope**   One operator on one computer. DSphere is the sole automated route for social sites. Where unavailable, restricted or unproven, supply a manual package and a reminder. No direct social network APIs, automated form filling on restricted sites, or hidden fallback. The operator opens the site, transfers content and completes publication independently. A pasted link or operator confirmation is labeled “Reported by you.” A browser outcome in doubt must be reconciled before offering a new submission. Model and media provider requests are a separate opt-in service for creative work.

These are planning references. No account was tested. Recheck rules per country, account type and operation before enabling any connector. If none of the five sites permits a particular action, ship that action as manual across those five. A controlled DSphere fixture proves integration only.

**Expansion order**   Add YouTube, Instagram, Threads, Weixin Official Accounts, Xiaohongshu, Bilibili, Kuaishou and Weibo by pilot demand. Then consider Reddit, Pinterest, Telegram, LINE, VK, Bluesky, Mastodon and country-specific communities. Prioritize by active customer demand, permitted operations, reliability on both OSes and ongoing maintenance. For Weixin formatting use the existing editorial skill, preserve text and inline assets, and keep publication separate. No claims of universal automated access.

## Social data and local history

FreeSocial collects social data exclusively by scraping authorized pages in DSphere Browser through dsphere-agent MCP. This includes social profile details, existing post lists, publication status, trend observations, inbox items, comments and counters. Save all collected values, source references, timestamps and coverage in local SQLite. Every dashboard and report reads committed rows. See the [data contract](data.md).

Show the operator when the last successful collection occurred and whether the latest run was complete. With no permission or connection, preserve previously authorized data only while retention and access allow. Show its age or an unavailable state. Never fetch through another source or fill a gap with generated numbers. Manual handoff is for outbound content only. Local creative work, private notes and generated assets are separate from measured social facts.

## After publication

**Published posts** groups verified posts and previously published posts discovered in DSphere Browser by brand, account, campaign and date. Open a post to see its source link, platform timestamp, latest sample, cumulative history and change over the selected window. Keep article reads, video views, unique reach and impressions distinct. Display likes or reactions, saves, shares, comments, reposts, clicks, watch time, completion rate and follower gains when the source provides them. Show platform definitions and units. A missing field displays a dash with its reason. A measured zero displays 0.

- A verified publication creates a monitor entry. Enable recurring reads per account, initially off. Offer refresh now, hourly, daily and pause with the next run in local time. Only approved read scopes run. On sleep resume with one fresh snapshot. Enforce source limits and avoid bursts. Flag stale, partial, paused, restricted and unavailable data.
- Use the selected monitoring agent or LLM through dsphere-agent MCP in DSphere Browser for permitted live reads. Persist each verified scrape in SQLite. For restricted sites, disable refresh and label any retained snapshot with its age.
- The comments pane displays permitted author labels, text, time, thread context, local read flags and collection coverage. A visible count can exceed accessible comments. Deduplicate overlapping browser collections. Keep drafts for replies separate from send approval. Monitoring grants no permission to like, reply, moderate or publish.
- Alert locally on new comments or a user-defined metric threshold. Deduplicate by event. Show a direct route back to the exact post. No automatic outreach.

## Add an account in FreeSocial

1. Open **Accounts → Add account** (账号管理 → 添加账号) in the active brand. Start locally without Work Portal, or choose **Preview sync** on the same page to inspect an existing Work record.
2. Search the [offline directory](platforms.json) of 60 services by English or Chinese name, alias or domain. Filter by category. For example, REDnote and 小红书 resolve to one entry. Show the logo, localized name and home domain together. Selecting a service fills the Account Center URL when a preset is available. For a service outside the catalog, the desktop design allows a custom destination with a name, HTTPS home page and local mark. It starts with drafting and export only.
3. Enter the account name. The optional [Account Center](account-center.md) URL can point to a profile on the selected platform. Check for duplicates within the brand and platform. Preserve previously saved public IDs when editing names. Preserve typed input on validation failure. Never solicit social passwords or session information.
4. **Save account** creates a local SQLite record marked **Unverified**. Show the account in Studio immediately for local editing. Switching between two accounts on a service keeps the intended identity visible and invalidates any approval tied to the old account. Saving makes no external changes.
5. To enable a live operation, explicitly select a DSphere browser instance, sign in there if necessary and verify the intended identity through dsphere-agent MCP. Stop on mismatch or ambiguity. Show supported operations separately. Work Portal linking and reviewed push remain optional, separate actions.

### Logos wherever names appear

Keep the platform logo directly beside every social account name or standalone handle, including comment authors, sync conflicts and historical records. Pair every agent and LLM name or model identifier with its own logo. This includes discovery, search results, both sides of a selector, defaults, inline suggestions, creative jobs, approval dialogs, scheduled tasks, receipts, monitoring, errors, tooltips and notifications. If a notification cannot render a logo, use a generic action title and open the fully identified detail view. Leave user-authored content untouched.

Use a specific tool or model mark when available. For custom or unidentified profiles use a saved local logo or generate a distinct, persistent mark per profile. A compatible endpoint protocol alone cannot determine a vendor. Keep text legible, provide a localized accessible name, and distinguish accounts and profiles with the same name by handle, server or profile alias. Never rely on color or a logo to authorize an action.

## Work Portal preview in Accounts

**Accounts** is the single location for manual setup and two-way sync. Keep one navigator entry, title, document tab and account list. The [default view](design/accounts-windows.png) shows each account’s publishing eligibility separately from its Work Portal state. **Preview sync** expands the [same roster](design/accounts-preview-macos.png) with values, change direction, conflict resolution and a count of selected pulls and pushes. A Work-only account becomes available in Studio after a reviewed pull. Local entries without a confirmed mapping remain excluded from automatic matching. Cancel returns to the roster without applying a change.

Use DSphere’s dedicated account tools for Work Portal records. Save permitted account mappings and sync state to local SQLite. Verify the active social identity separately on a permitted DSphere page before using the account. Choose the organization, an existing Work application and the FreeSocial brand. **Preview sync** shows local and Work values, direction and permission for each change. Pull visible account records into the brand, or push reviewed changes back. A new local account can request creation of a Work record through DSphere's trusted form. Creating a Work record does not register a new social identity. The user confirms any ambiguous mapping.

The initial shared fields are Work account name and remark where allowed. Read enablement and permitted actions from Work. Keep brand tags, editorial settings, watch preferences and engine choices local. A conflict offers Keep Work, Keep FreeSocial or Skip. Show success per field only after readback. Never sync credentials, cookies or private login inputs. Removing a local link has no remote deletion effect. Pause dependent jobs if the account disappears, access changes or identity is uncertain. Preview requires an explicit decision before outbound changes.

## Device setup

Provide three dedicated pages for [Local agents, LLM providers and DSphere Browser](setup.md). All three work without a selected social account. Keep installation and configuration separate from task permissions, authentication and publication approval. Opening a guide or scanning a directory never starts a job. Show logos and full official URLs in the inspector. Offer a copy action for offline use.

## Interface languages

Ship English and Simplified Chinese. On first open, match the OS language to a supported locale, otherwise use English. Provide a persistent, per-user language switch under Settings and in the status bar. Apply immediately to menus, dialogs, navigation, tooltips, status, notifications, accessibility labels and errors. Keep the interface locale separate from brand language, channel copy and time zone. Never translate an existing post or comment as a side effect of switching. Use localized dates, numbers, units and relative times. Preserve IME composition, unsaved edits, filters, approvals and stable IDs.

## Interface contract

The [desktop window specifications](design/README.md) define native macOS and Windows frames, menus, resizable panes, a campaign navigator, document tabs, contextual inspector and status bar. Show the active account on every external action. Collapse the inspector when the editor needs more room. Use keyboard-accessible tables, visible focus and text with status colors. Support English and Simplified Chinese from the first pilot, Unicode and IME input throughout, localized dates, expandable translations and layouts tested with right-to-left content. Use system window controls and Cmd on macOS or Ctrl on Windows. The mockup demonstrates selected interactions with fictional data. These sketches describe the intended full product.

```text
01  Setup & connections
    [Brand name] [Language] [Time zone]              [Create workspace]
    [DSphere instance • browser connection] [Check]    [Connect account]
    [Channel | identity | allowed operations | expiry] [Disconnect]

02  Today
    [Workspace ▾]  Today · local zone                    [+ Campaign]
    Needs you      [reason | campaign | account | next step] [Resolve]
    Due today      [time | channel | version | delivery method | state]

03  Trends
    [Topic] [Market] [Language] [Source] [Window ▾] [Run once] [Watch]
    [Signal | change | sample | collected at]  [Sources] [Create brief]

04  Studio
    [Campaign] [Source] [Douyin] [TikTok] [X] [Facebook] [LinkedIn]
    [Title / brief / sources]    [Format ▾] [Engine ▾] [Generate draft]
    [Editable content]           [Channel preview | warnings | version]
    [Media strip] [History]      [Compare changes] [Review delivery →]

05  Media
    [Library | Image | Video] [Import] [Generate] [Provider] [Estimate]
    [Assets]   [Canvas / crop / safe area]     [Rights / alt / cover]
    [Shots | trims | subtitles | sound]         [Render] [Use version]

06  Review
    [Account | audience | disclosure | revision | route | validation]
    [Publishing agent or LLM per post] [DSphere Browser / account]
    [Final text + exact asset] [Now / time + zone] [Selected targets]
    [Back to edit] [Export separately] [Approve DSphere publishing]

07  Calendar & run details
    [Week | List] [Brand] [Zone]    [Time | target | status | actions]
    [Run] [Evidence] [Check status] [Pause pending] [Manual handoff]
    Unknown → [Check status] [Record evidence]     Retry unavailable

08  Agents & models
    [Local agents] [Scan] [Add executable] [Version | mode | Test]
    [Provider] [Endpoint] [Model] [Write-only key] [Test] [Save]
    [Task → engine] [Data sent] [Spend ceiling] [Remove key]

09  Inbox & insights
    [Account] [Unanswered] [Thread] [Draft reply] [Review and send]
    [Time range] [Metric definition] [Coverage] [Compare] [New brief]

10  Published posts / 已发布内容
    [Account] [Campaign] [Post] [Period] [Last sample] [Refresh] [Pause]
    [Reads or views | Likes | Comments | Shares | Saves]  [7-day chart]
    [Comments | Coverage | Unread only | Mark read] [Draft a reply]

11  Accounts / 账号管理                                 [Preview sync] [Add account]
    [Logo • Account name | Platform | Status | Work Portal | Use in Studio]
    [Add • Search names, aliases or domains | Platform • Website | ID | Save]
    [Preview • Organization | FreeSocial remark | Work remark | Direction]
    [Resolve conflict] [Cancel preview] [Apply selected] [Verify results]

12  Desktop status bar / 状态栏
    [Save state] [Time zone] [DSphere status] [English / 简体中文]

13  Local agents / 本地智能体
    [Search] [Status] [Locate tool] [Scan again]
    [Logo • Agent | Detected version | Installation] [Guide • Official URL]

14  LLM providers / 模型提供商
    [Search provider, model or host] [Region] [Protocol] [Base URL]
    [Logo • Model ID] [Key portal] [API key] [Test connection] [Save profile]

15  DSphere Browser / DSphere 浏览器
    [Logo • Browser installation | MCP | Connection | Instances] [Check again]
    [Official download] [OS guide] [Choose instance] [Account setup]
```

| UI | Defaults and ownership | Action rules and feedback |
|---|---|---|
| 01 | Operator creates a brand, confirms suggested OS zone and chooses accounts individually. No session chosen on ambiguity. | Check connector and browser separately. Display exact account, platform and available actions. Revoking an account suspends queued work. Skip setup for local drafts. |
| 02 | Current brand only. Sort unknown results and expiring work first, then due time. | Resolve opens the exact affected row. New campaign starts an unsent brief. Background work stays associated with its original brand after switching. |
| 03 | A bounded manual run by default. Show source time, sample size, geography and missing data. | Require selected authorized sources and a budget for recurring reads. Deduplicate by source ID or canonical URL. Compare equal windows within one source. Show insufficient data for an empty baseline. A brief links to its evidence. |
| 04 | Source is editable. Derive independent child versions with saved parent revision. Show last compatible engine. | No automatic propagation over edited children. Review suggested differences before applying. Count using the target's declared rules. Block invalid submissions and identify the field. Ignore hotkeys during IME composition. |
| 05 | Original files are immutable. New edits produce derivatives. Give a preview of prompt, inputs, output format and known cost before a paid job. | Require consent to send selected assets. Validate readable output, type, dimensions, duration, subtitles and usage rights. Preserve previous output on cancellation. A text engine can write a storyboard. Rendering requires a capable provider or local tool. |
| 06 | Select no targets by default. Show account, language, time, publishing engine, DSphere instance, cost and exact revision. No assumed privacy choice. | Only the operator can approve. Validate each selected row. Separate draft upload, publish, schedule and manual reminder verbs. Show the effect count. An edit to content, assets, route, publishing engine, browser binding, identity, visibility or time invalidates that approval. |
| 07 | Use the workspace zone with local equivalent. Persist UTC instant and IANA zone. | Ask which occurrence of repeated local time. Reject nonexistent times. Moving a card requires reapproval. Distinguish platform scheduling from local scheduling. On missed local time, ask to reschedule. Never auto-send a backlog. |
| 08 | No provider or fallback enabled initially. Allow text, image, video, vision and audio choices by task. | Show discovered, configured, tested and usable separately. Validate host/model pairing. Test explicitly with synthetic data. Show a masked reference after saving, never reveal the key. Removing a key pauses dependent work. |
| 09 | Only authorized sources. Human review for every outbound reply. | Match the exact thread and account immediately before send. Show incomplete fetches and metric definitions. Keep unavailable values distinct from zero. No automated engagement campaigns. |
| 10 | Default to the active brand and recent posts. Recurring monitoring is opt-in. | Disable live refresh when unsupported. Retain prior samples and display freshness, incomplete reads and errors. |
| 11 | One roster for manual accounts and Work Portal changes. No initial binding or selected changes. | Prevent duplicates, allow local drafts and verify live identity separately. Preview changes inline, skip unresolved conflicts and verify each applied record. |
| 12 | Default from the OS. Apply the user's language preference immediately. | Preserve draft and job state. Provide accessible labels in both languages. |
| 13 | Show installed, missing, unsupported and unresolved tools in one searchable inventory. | Separate detection from an authorized version probe. Preserve previous evidence on failure. |
| 14 | Show dated regional presets and a custom endpoint path. | Invalidate tests on change. Never transfer a key across endpoints. Keep account access unverified until tested. |
| 15 | Read connector readiness independently of accounts. | Show matching OS instructions. Require explicit instance selection if multiple browsers are online. |

### Exceptional states across screens

| State | What the operator sees and can do |
|---|---|
| Empty / loading | Offer one relevant first action or a sample. During refresh preserve the last snapshot with age, mark it stale and disable decisions requiring fresh data. |
| Saved / conflict | Show revision and last durable save. On concurrent edits preserve both drafts and show a comparison. Never overwrite silently. |
| Failure / partial | Show the failed destination, reason, saved work and permitted action. Successful siblings remain locked. “Retry failed” includes only proven safe attempts. |
| Denied / disconnected | Show which permission, tool or account is missing. Open setup or export. Keep local editing available. |
| Canceled / unknown | Stop further dispatch. Preserve evidence and in-flight status. Check external state before offering another attempt. No verified result means no published badge. |

Cmd/Ctrl+N starts a brief, Cmd/Ctrl+S flushes local edits and Esc closes the current panel with focus restored. Back and close retain saved work. Warn about unsaved changes, pending local schedules and in-flight jobs on quit. Disable duplicate submissions in UI and enforce uniqueness in the runtime. Support keyboard-only review, accessible labels, 150% scale, visible selection and captions.

## Use cases and acceptance

Each row is both a requirement and its acceptance test. P0 is required for the first pilot, P1 for broader daily operations. A route is eligible for release only after its own live gate.

| ID · actor and job | Given | When | Then | Evidence |
|---|---|---|---|---|
| 01 P0 · Operator separates brands | Two brands with similarly named accounts | Switch brand during a running job | Old job retains identity and cannot appear as the new brand's delivery | Two-window integration and restart |
| 02 P0 · Operator chooses a local agent | Known alias, missing dependency, custom command | Scan, test, select and cancel | Deduplicated inventory shows real modes and errors. Only compatible tools can run. Partial output survives cancellation. | Native OS fixtures plus real CLI |
| 03 P0 · Operator brings a key | A custom model endpoint and credential | Test, save, reopen and revoke | Selected model answers. No plain key in settings or diagnostics. Revoked route stops. | Provider fixture and OS store |
| 04 P0 · Editor adapts one article | One source and five destinations | Edit the Chinese variant then update source | Five previews remain distinct, changed source is flagged and hand edits survive | Revision readback and Unicode export |
| 05 P0 · Editor creates assets | Text engine plus selected media engines | Make an image and a subtitled video, replace one derivative | Original and prior exports remain intact. Unsupported engines are excluded. | Decode files, compare metadata and references |
| 06 P0 · Operator uses DSphere | Two instances or an expired session | Prepare an allowed draft | No ambiguous action. After explicit binding, only the selected instance receives the task. Disconnection pauses it. | MCP test publisher and draft readback |
| 07 P0 · Publisher approves a batch | Two valid versions and a manual channel | Approve, then alter one target | Only unchanged authorized deliveries proceed. A blocked channel offers export separately. | Compare approval records and actual calls |
| 08 P0 · Publisher recovers | A platform accepted the request before timeout | Restart and check status | Exactly one remote item, no second submit. Unresolved outcomes remain unknown. | Controlled lost response and fresh read |
| 09 P0 · Publisher schedules | Ambiguous local time or sleeping PC | Choose an instant, miss it and reopen | Explicit instant saved, missed item requires a decision | DST fixtures and sleep/wake on both OSes |
| 10 P0 · Analyst finds ideas | Two permitted DSphere collections saved in SQLite | Compare windows and create a brief | Citations, region, sample and age survive. No publication follows. | Fixture calculations and provenance |
| 11 P0 · Creator adds a niche network | No supported connector | Define a destination and export | Text, media, metadata and checklist are readable. No network action is offered. | Offline round trip |
| 12 P1 · Community manager responds | Eligible thread and partial metrics | Review a reply and inspect results | Exactly one approved reply to the correct thread on a permitted route. Unavailable measures stay blank. | Authorized sandbox or blocked gate |
| 13 P1 · Analyst watches a market | Scheduled watch and partial source outage | Run twice | Deduplicated results, explicit coverage, bounded costs and a pause control | Two scheduled runs and restart |
| 14 P0 · Operator chooses who publishes | Two posts with different selected engines and one scheduled item | Approve and run each on the controlled test site | Each submit originates in its bound engine session, crosses dsphere-agent MCP and reaches only the selected DSphere account. Each verified result has a separate receipt. | Correlated engine, MCP and test-site records |
| 15 P0 · Operator prevents substitution | Missing engine, disabled MCP, changed instance or restricted destination | Request publish now, resume or let the scheduled time arrive | No submit, no alternative route and no published state. A changed binding requires new approval. | Negative integration cases and empty test-site write log |
| 16 P0 · Operator monitors a published post | Authorized article and video samples plus a partial browser collection | Refresh twice, mark a comment read, pause and reopen | Reads and views stay distinct. Missing counts stay unavailable, zero stays zero, repeated comments appear once and pause persists. | Source fixtures, DSphere readback, storage checks |
| 17 P0 · Operator syncs Work accounts | New Work record, local rename, both-side remark edit and revoked account | Preview, choose directions, apply and refresh again | Pull and push converge on selected fields. Conflicts wait. Revocation pauses jobs. No duplicate, secret transfer or remote deletion. | Controlled organization round trip and denial tests |
| 18 P0 · Operator changes language | Edited bilingual draft with approved job | Switch English → 简体中文 → English, restart | UI locale persists. Content, permissions, timestamps and identities are unchanged. | Both OSes, IME, menus and accessibility checks |
| 19 P0 · Operator opens history offline | A complete DSphere scrape followed by a failed one | Restart offline and open Trends and Published posts | Both read the last committed SQLite sample with its original time. No fallback data appears. Without history, show unavailable. | Reopen the database and compare the displayed values with the captured evidence |
| 20 P0 · Operator repeats collection | Overlapping comment pages, a hidden count and a displayed zero | Interrupt one page commit and resume it twice | No duplicate rows or lost checkpoint. Missing stays missing. Zero stays zero. No partial run claims complete coverage. | SQLite fault injection and controlled DSphere browser fixture |
| 21 P0 · Operator adds an account offline | No Work link, two brands and a second account on the same platform | Find by alias or domain, save, repeat and restart | Logo, URL and ID prompt match. Only one local row per scoped ID. Drafting works. No external requests. | SQLite reopen and duplicate tests |
| 22 P0 · Operator distinguishes identities | Identical display names on different platforms | Inspect account creation, selectors, comments, conflicts, approvals and history in both locales | Each name retains its platform logo and accessible context. No mistaken selection. | Component checks and OS screenshots |
| 23 P0 · Operator identifies every agent and model | Recognized agent, custom model and unavailable profile | Open pickers, change task defaults, approve, inspect receipts and restart offline | Every named engine has the same adjacent logo throughout. A custom mark survives restart and removal from discovery. | UI assertions, keyboard checks and historical readback |
| 24 P0 · Operator detects local tools | Installed tool, alias, missing agent, unknown version and disabled feature | Scan, inspect the official guide and rescan | Logos, observed versions, installation status and vetted URLs match. No automatic install or execution. | Native discovery fixtures and path changes |
| 25 P0 · Operator configures a provider | Offline directory and two regional endpoints | Select a model, change region and test the new profile | Base URL, logo, model and key portal match. Credentials stay isolated. | Catalog validation, negative tests and OS vault readback |
| 26 P0 · Operator connects DSphere | Missing browser, failed discovery, disconnected browser and two online instances | Follow setup, recheck and choose the correct instance | Failures stay distinct. Only an explicitly selected instance can be bound. | Connector fixtures and both OS installation walkthroughs |

**Operational defaults for validation**   On a defined reference laptop with 10,000 local variants, target cold usable Today within 3 seconds p95 and saved variant switch within 250 ms p95 over 30 trials. Confirm hardware at pilot setup. Autosave after 500 ms idle and flush on navigation. Persist drafts and owned assets until explicit deletion. Block deletion of referenced versions until dependencies are resolved. Export a portable campaign folder with UTF-8 text, optional Markdown/HTML, media, subtitles, rights notes, manifest and per-account checklist. No keys, browser data or pending authorizations in exports. Retention, rollout and outstanding product decisions are in the [design](architecture.md) and [plan](delivery.md).

## Desktop navigation · 1.1

Hide the standalone Monitors page. The Monitoring group keeps Trends and Comments Inbox. Neither the dashboard nor inbox should offer navigation or instructions for a hidden page in either language. The desktop renderer owns this presentation change. Existing recurring tasks, SQLite history, trend tracking and comment collection remain intact.

## Desktop dashboard · 1.2

Show account totals, platform distribution and growth from confirmed Account Center profiles only. Remove the monitoring counter, monitor instructions and post activity charts, even when historical post readings exist. Preserve the inbox unread count and publishing status. The renderer owns this display change. Keep saved records, schedules and other pages intact.

## Posts · 1.0

The desktop Posts page groups saved published content by account in the active workspace. Open it offline, choose all accounts or one account, and search titles and links. Show the platform logo and account name, latest available metrics and when they were collected. Open post details as a subpage and keep sync progress in the right drawer. Support English and Simplified Chinese, loading, empty, no matches, unavailable data and retry.

The social feature owns a read-only SQLite query over account discoveries, direct post samples and verified publication receipts. Match the current browser and Work binding, retain older discoveries beyond the recent history window, and deduplicate by account and validated permalink. Never turn profile totals, drafts, unverified queue items, trends or unsampled watch configurations into posts. Distinguish discovery likes from post metrics, preserve displayed units and avoid invented publication dates. Opening the page starts no browser activity. Repeating discovery must preserve existing post refresh settings. Verify account isolation, older links, repeated readings, absence versus zero, both languages and navigation. No schema migration.

## Posts · 1.1

Replace account discovery on Posts with a one-time, read-only Sync posts action. The operator selects a connected account and engine in a right drawer. Show progress, cancellation, saved count, partial results and errors in both languages. The social runtime checks the current binding, obtains approval, reads the published listing through DSphere Browser and saves validated links and available observations locally. Repeated syncs update the same account links, retain older records and leave recurring jobs unchanged. Verify isolation, deduplication, cancellation and the offline list. No schema migration.

## Posts · 1.2

Keep the Sync engine dropdown and fee notice in the Sync posts drawer. Keep setup shortcuts on the setup screens. Enable Sync via DSphere when the selected account is connected and the selected engine is usable. Treat the macOS ChatGPT bundle’s Codex launcher and its matching executable as a single installation. Keep independent installations distinct. Preserve the runtime checks and approval before a read.

## Posts · 1.3

Show post sync progress in the same drawer as setup. Match Account Center with a timeline, selected account, live DSphere tab preview, stop control, partial or successful counts, and a failed step with recovery. Drive each stage from the operation, including approval, account verification, opening, finding posts, collecting, validating and saving. Stream only the current request's verified tab and keep screenshots in memory. Stop capture before releasing the tab and show the final result only after local commit. A missing preview must not block sync. Support English and Simplified Chinese.

## Posts · 1.4

An approved account post sync reads the current listing and then each unique validated post in that listing through the selected engine and DSphere Browser. Limit the batch to 20 posts and up to 20 visible comments per post. Show the current post number, live tab, saved readings, partial data and failures. Refresh metrics opens progress for just the saved account permalink with its last selected engine or the workspace default. Skip the setup form and retain approval. No new periodic sync is started.

The social feature commits the listing and each successful post independently. Append daily SQLite samples and captured comments with the existing provenance and local calendar rules, update the deduplicated inbox and preserve read markers and watch settings. Keep completed work after interruption. Never replace missing metrics with zero. Verify date grouping, repeat reads, inaccessible posts, cancellation, scope and single-post refresh. The runtime owns bounded operation deadlines. A multi-page read needs a longer deadline than a single page. Keep existing operation budgets and cancellation intact.

## Browser compatibility · 1.1

FreeSocial selects the first usable, verified copy of dsphere-agent 2.1.12 across its supported installation locations, falling back to a verified 2.1.11 copy. Only pinned builds for the current OS and architecture may launch. If none qualify, explain the compatibility issue in English and Simplified Chinese on browser setup and during post sync. Preserve browser installation evidence, saved account bindings and existing approvals. Never retry a social action to switch versions.

## Posts · 1.5

During post sync or metric refresh, show reconnection progress if DSphere reloads while opening a page. Wait briefly for the bound browser only. If DSphere confirms the request never reached the browser, recheck the approved account and engine before one retry. If the result is uncertain, resume only from the same running task and its verified page. Otherwise stop with recovery guidance in both languages. Preserve previous daily readings. Cancel stops recovery. Publishing and other write operations never participate.

## Posts · 1.6

A public Weixin article may omit engagement data. A truncated article is never complete evidence. During a single-post refresh the approval covers a read-only check of the same account's published list if the article lacks usable data. Accept a listing reading only for one exact verified permalink. Show the source, preserve earlier article samples and never turn hidden counts into zero. A failed preview cleanup must not mask the original failure.

## Posts · 1.7

For one Weixin post with an existing account-list count, check the same account's published list first. Save only a newly verified, unique URL match with its own source and time before the second page opens. Continue to check the article for metrics and visible comments. If a browser reload loses the task, never resend the uncertain command. Show which source was interrupted and distinguish a fresh partial result from previously saved data. Retain article-first behavior for other posts.

## Posts · 1.8

Open a saved post as a full subpage under Posts. Back restores the search, account filter, expanded rows and scroll position. Keep link copying, provenance, missing values and one-click metric refresh with its progress drawer. Show a separate searchable comments list for the exact workspace, account, browser binding and post, combining repeat captures across days. Distinguish saved comments from the platform total. Share local read status with Comments Inbox. Support loading, retry, unavailable links, empty results and both locales. Opening this page must work offline and must never trigger a browser action.

## Posts · 1.9

When several local Douyin accounts share one signed-in default browser session and its label is inconclusive, verify the selected account before syncing posts or refreshing a post. Include this read in the sync approval. Read the visible Douyin ID on the built-in self page through DSphere and compare it with the confirmed Account Center profile for this exact binding. Continue only on a match. Distinguish a missing confirmed profile, an unreadable ID and a different account in English and Simplified Chinese. Do not switch accounts, replace profile observations or change publishing permissions. Keep explicit sign-out, conflicting sessions and uncertain opens blocked.

## Posts · 2.0

For a confirmed local Douyin account, read the ID and up to 20 published links from the self profile in the same DSphere task. Ignore unrelated menus, liked videos, recommendations and private entries. Match each video by its canonical URL and displayed video ID. Read the visible player counters and comment rows even when the initial browser observation is truncated. Save each validated page and its daily comment snapshot in SQLite. Show partial results for unavailable fields. Do not treat a play count as likes or an unnumbered button as zero.

## Posts · 2.1

From Post details, offer Reply beside Mark read on eligible saved comments, including previously read rows. Keep the selected post, filters and scroll position. Open a right drawer showing the sender, original author, exact comment, reply, engine and permission check. Require individual confirmation. Use the same operation from Comments Inbox. Recheck the binding, destination and exact thread before sending once through DSphere. A general post composer is never sufficient. Mark only the selected comment read upon verified success. Block unsupported, mismatched and ambiguous threads. Localize the flow in English and Simplified Chinese.

## Posts 2.2 · suggested replies

In Post details and Comments Inbox, the operator can generate one editable reply with the selected local agent or model. Show the saved post text and original comment before sharing them. Prefer the exact verified published revision, otherwise use the synced caption or title for that account and browser binding. Indicate limited context. With no saved post text, explain how to refresh or reply manually.

Drafting must never open the browser, send a reply, change read status or grant send permission. Keep an existing draft on cancellation or failure and offer undo after a successful replacement. Allow review and editing, then require separate permission and confirmation of the final text through the existing reply flow. Support English and Simplified Chinese. Keep suggestions in the drawer only.

## Posts 2.3 · reply progress

Post details and Comments Inbox share a right-side progress view for drafting and sending. Show the sender, recipient, chosen engine and current operation. Report actual steps and a live preview of the verified DSphere post tab during delivery. An approved draft returns to the editor. Declining approval preserves the text. Before submission, allow stopping just this request. Keep verified delivery, failed steps and uncertain outcomes visible. Never offer a resend for an uncertain outcome. Keep previews temporary and localize both flows in English and Simplified Chinese.

## Browser compatibility · 1.2

On macOS, find DSphere Browser through the per-user temporary directory that macOS assigns, so the result does not depend on which terminal or tool started FreeSocial. When DSphere reports that the browser is open but not connected, or that its state is unclear, show that state in English and Simplified Chinese with guidance to check DSphere Browser for a device restriction notice. Do not offer or perform a launch in either state, including from the dashboard and when opening an account. Keep checking automatically. A browser reported as closed keeps its launch action.
