# FreeSocial

**English** · [简体中文](README.zh-CN.md)

FreeSocial is a Windows and macOS desktop app for creators managing multiple brands. Prepare one post for several accounts, schedule it through DSphere Browser, and follow engagement from the same workspace.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/FS-001/desktop/0.6/dashboard-dark.png">
  <img alt="FreeSocial dashboard showing the connected agent and browser, scheduled posts, active monitors and unread comments" src="docs/FS-001/desktop/0.6/dashboard.png" width="100%">
</picture>

*FreeSocial 0.6 on macOS. All screenshots use fictional accounts, activity and connection states.*

## Run the desktop preview

Use Node.js 22.23.5 and pnpm 12.21.0 from the project root.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Switch workspaces at the bottom of the sidebar. Open **Settings** (⌘+, on macOS or Ctrl+, on Windows) to change the language, appearance or background tray mode for all workspaces. Before upgrading an existing installation, quit older copies and back up the application data folder, including the vault. This version upgrades the local database to schema 5.

Unpackaged builds write [development trace logs](docs/FS-001/development-tracing.md) locally. Set `FREESOCIAL_TRACE=0` before launch to disable them.

## Set up your workspace

| Screen | What to do |
|---|---|
| [Accounts](docs/FS-001/desktop/0.6/accounts.png) | Choose **Add account**, search the [platform directory](docs/FS-001/platforms.json), and enter the account name. Use **Bind DSphere** and **Verify** to check the browser session. Choose **Open** to see progress, a live DSphere tab preview through sign-in verification when available, and the result. Select the row to open **Account Center**. On Douyin, choose **Read profile** and review the totals before saving. |
| [Work Portal](docs/FS-001/desktop/0.6/sync.png) | In **Accounts**, open **Work Portal → Read Work accounts**. Import selected accounts or compare a linked record before pulling or pushing changes. A push changes the remote record. |
| [Local agents](docs/FS-001/desktop/0.6/agents.png) | Open **Agents & models**. The startup scan lists detected agents first. Select a row for version, installation and connection details. See [agent compatibility](docs/FS-001/FS-001-T10.md). |
| [LLM providers](docs/FS-001/desktop/0.6/providers.png) | Switch tabs to configure a [provider](docs/FS-001/providers.json) or edit a saved profile. Leave the key blank to reuse it for the same destination. For a local server, choose **Custom endpoint** and enter its loopback URL. |
| [DSphere Browser](docs/FS-001/desktop/0.6/browser.png) | FreeSocial checks for the browser automatically and shows installation instructions if it is missing. Select an engine and browser instance, save the binding and test it. |

## Prepare and schedule a post

Choose **Queue post** in the sidebar. Import your media, enter the title and caption, then select the target accounts. Expand **Per-account caption overrides** to tailor the text. Click anywhere in **Schedule time** to open the calendar, or type a date and time. Leave it blank for immediate delivery after approval.

![Prepare and queue post drawer with a photo, a caption, and two selected accounts](docs/FS-001/desktop/0.6/composer.png)

Choose public publishing or a supported platform draft, select the engine, and review each destination before confirming permission. A scheduled approval authorizes submission at the chosen time. Model calls may incur charges.

- [Publish Queue](docs/FS-001/desktop/0.6/queue.png) shows scheduled jobs, drafts and verified links. If an outcome is uncertain, use **Verify published URL…** before attempting another submission.
- [Schedule](docs/FS-001/desktop/0.6/schedule.png) lists upcoming deliveries and recurring monitors across workspaces. Keep FreeSocial running, or enable **Background System Tray Mode** in **Settings** before closing the window.

## Follow posts and trends

Open **Dashboard → Account growth** and select an account to compare followers, following, likes received and posts over 7, 30 or 90 days. Hover over a chart or focus it and use the arrow keys to inspect the same day across all four charts. Each day uses the last confirmed profile sync saved locally. Gaps mean a reading was unavailable.

- **Posts** groups saved posts by account. Open a post to see its engagement and search saved comments by author or text. Read status is shared with Comments Inbox. Choose **Reply** on an eligible comment or **Reply via DSphere…** in Comments Inbox. Select a local agent or LLM and write your own response or choose **Generate reply**. Before generation, review the original comment and the saved post text that the engine will receive. If only a synced title or caption is available, the preview says so. Edit the suggestion, regenerate it or restore your previous text. Sending requires a separate review of the account, original comment and final reply. The progress panel follows drafting and delivery, shows the verified DSphere tab when available, and reports whether the reply appeared in the original thread. If delivery is uncertain, check the thread in DSphere before trying again. Choose **Sync posts**, select an account and engine, and approve the read. DSphere Browser checks up to 20 recent posts and captures available engagement metrics and up to 20 visible comments per post. The drawer shows the current post, live preview and any incomplete results. **Refresh metrics** opens progress for just the selected post with the saved engine. SQLite keeps each reading by local calendar day, including repeated reads. Comments Inbox combines repeated comments. Existing schedules stay unchanged.
- [Trends](docs/FS-001/desktop/0.6/trends.png) shows ranked topics. Choose **Queue post** beside a topic to start a post with its source.
- [Comments Inbox](docs/FS-001/desktop/0.6/inbox.png) groups comments from monitored posts. Read the original comment and review a reply before approving it.

## Daily operations preview

- **Dashboard → Morning briefing** lets you select accounts and an engine for a read-only run. Enable tray mode for a daily schedule. Read the approval for each account. Browser reads can incur model fees. A partial run can resume incomplete steps. **Summarize saved data** uses local rules and saved comments.
- **Posts → Checkpoints** is off by default. When enabled for an account, FreeSocial checks verified posts after 2 hours, 24 hours, 72 hours and 7 days. **Analytics & Benchmarks** shows actual observation times, campaign versions and same-account comparisons. Timing starts at verification. Older posts without a verified time retain latest readings only.
- If a reply is unconfirmed, reopen that comment and choose **Verify only**. This checks the same thread without sending another reply.
- **Settings → Export or restore** creates an unencrypted workspace copy. Keep it private. Restore creates a separate profile with unlinked accounts and read-only post history. No credentials, scheduled tasks or approvals transfer. See [scope and recovery instructions](docs/FS-003/implementation.md).

## Platform support

[Workflow guide and evidence](docs/FS-001/channels.md)

| Account | Content in the publishing drawer | Discovery and post checks |
|---|---|---|
| Douyin and TikTok | Caption with one MP4 or MOV | Hot or Explore list and the account’s public video link |
| Facebook | Text with optional images or video | Trending section when visible and a public post link |
| Xiaohongshu | Title, note and 1–9 JPEG or PNG images | Explore topics and a public note link |
| Weixin Official Accounts | Title, body and one JPEG or PNG cover | Visible console topics and a public article link |
| X and LinkedIn | Manual export and copyable destination | Manual checks in DSphere Browser |

Use the automated profiles only with permission for the specific site and activity. Each requires a recognized account, page and controls. The app stops if it cannot verify them. A verified publication creates a post monitor. Abbreviated counts are shown as written and excluded from numerical changes and alerts. Discovery pages require a visible trends list. A general feed is insufficient.

The existing mastodon.social and bsky.app profiles remain available. The 60-platform directory includes services without automation. Verification used a local model and real DSphere Browser on disposable pages with simulated Work accounts. Live platform compatibility is unconfirmed.

See the [local workspace implementation](docs/FS-001/implementation.md) for build notes. Run `pnpm lint`, `pnpm test` and `pnpm smoke` for local checks. Use `pnpm run pack` and `pnpm smoke:packaged` to build and check an unpacked app for this computer.

## Why DSphere Browser

We chose DSphere Browser because it’s easy to use and gives us the best experience for keeping accounts separate while managing several brands on one computer.

Imagine you manage two brands on the same platform. You can keep both signed in, choose the account for each post and switch between them without repeatedly signing out. DSphere keeps [each account in its own browser session](https://www.dsphereai.com/en/home.html). FreeSocial will show the platform logo and account name at approval and check the active identity again before publishing.

**Security is a deciding factor.** We consider DSphere the most secure AI browser for this workflow. That’s our project’s assessment, based on the [session isolation and access controls DSphere describes](https://www.dsphereai.com/en/features.html). DSphere says it [encrypts saved passwords and keeps them out of the agent’s reach](https://www.dsphereai.com/en/home.html). We haven’t independently ranked browser security across the market.

[Download DSphere Browser](https://work.dsphereai.com/download/index.html) · [View the setup guide](docs/FS-001/setup.md)

## Social data flow

**DSphere Browser → dsphere-agent MCP → validation → local SQLite → desktop views**

Scrape permitted pages for social profiles, posts, comments, trends, engagement and publication evidence. When collection is unavailable, show the last committed sample and its age, or mark the data unavailable. No external analytics feeds or report imports. Work Portal account administration remains a separate DSphere capability.

## Design archive

The [original desktop designs and editable SVGs](docs/FS-001/design/README.md) and [offline prototype](docs/FS-001/studio.html) document the initial concept. The screenshots above show the current desktop app.

## Design documents

| Document | What to review |
|---|---|
| [Product brief](docs/FS-001/product.md) | Daily workflows, channel coverage, fifteen screen sketches, permissions and acceptance tests |
| [Desktop architecture](docs/FS-001/architecture.md) | Runtime, feature modules, DSphere MCP, local agent discovery, custom models and recovery |
| [Data collection and SQLite](docs/FS-001/data.md) | Page evidence, local persistence, example schema, offline reads and failure recovery |
| [Platform directory](docs/FS-001/platforms.json) | Embedded identities, search aliases, URLs, logo paths and sources for 60 services |
| [Delivery plan](docs/FS-001/delivery.md) | Pilot milestones, first implementation unit, integration tests and open decisions |
| [Engineering standards](docs/engineering-standards/adoption.md) and [project instructions](AGENTS.md) | Pinned standard, responsibilities, checks and release gates |
| [Design verification](docs/FS-001/verification.md) | Evidence collected and limits of the current work |

## Publishing rule

**Selected agent or LLM → dsphere-agent MCP → DSphere Browser → approved account → verified post**

Every post uses this path, including each item in a batch and each scheduled post. The operator reviews the publishing engine separately from the writing engine. The scheduler only wakes a job. If the selected engine or browser is unavailable, the account changes or site rules restrict automation, publishing is blocked. Export remains a separate option for work outside FreeSocial. A manual completion record never counts as a verified publication.

## License

FreeSocial's original code and documentation are available under the [MIT License](LICENSE). Third-party assets and trademarks remain subject to their owners' terms. See [NOTICE.md](NOTICE.md) for credits and license notices.
