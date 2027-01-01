# FreeSocial

**English** · [简体中文](README.zh-CN.md)

FreeSocial is a Windows and macOS desktop workspace for one creator managing several brands. Write a source article, adapt it for individual accounts and export each version with its media.

## Run the desktop preview

Use Node.js 22.23.5 and pnpm 12.21.0 from the project root.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

1. Choose **New draft** from any page or **Edit** in Studio or Review. The editor opens in a drawer on the right. Click **Save** to return to the preview or use **⌘S** or **Ctrl+S** to save and continue editing. The bottom bar switches between English and 简体中文.
2. In **Accounts → Add account**, search the directory and choose a platform. Enter a name and public handle in the drawer, then choose **Save account → Use in Studio**. Select **Edit** on a saved account to update its local name or handle. Work sync remains a separate action.
3. In **Media**, import a file or design a PNG cover and a five-second WebM title clip. Save, quit and reopen the app.
4. Choose **Review delivery → Export package…** and pick a folder. Open `post.md` and `manifest.json` alongside the media files. Export is local. Calendar shows both local reminders and separately approved publishing jobs.

The 0.4 desktop build upgrades the workspace database to schema 4 on first launch. Close older copies first. To retain a rollback option, keep a copy of the complete application data folder including the vault before upgrading.

## Publishing and monitoring in 0.4

1. FreeSocial checks DSphere Browser automatically. Its setup page shows an installation guide only when the browser cannot be found. In **Accounts → Work Portal**, choose an online instance and read the Work roster. Import an existing record with its public handle, pair an existing local account, or use **Find Work application** to open DSphere’s trusted creation form. Review both the name and remark before choosing pull or push. A confirmed push can change a real Work record. Unlinking is local.
2. Open **Agents & models**. FreeSocial restores the last agent inventory from local SQLite and scans in the background at startup without running any tools. In **Local agents**, detected tools appear first in green. Select a row to open its details drawer with version, paths, installation instructions and available modes. Use **Scan again** after installing a tool. Go to **LLM providers** to add a model. Click **Edit** beside a saved profile to open the right-side drawer. Keep the key field empty to reuse it for the same destination. Changing a hosted endpoint, region or protocol requires entering a key again. HTTPS profiles use OS-protected keys. For a local Chat Completions server use **Custom endpoint** with `http://127.0.0.1:8080/v1` or the correct local port. No key is sent to loopback. Choose a detected local agent separately for writing, publishing, trends and post monitoring. FreeSocial sends prompts to the selected agent and receives replies directly. Open the agent drawer to set an optional encrypted key for this installation, or configure the agent’s own local service if its command is unsupported. Reapprove older tasks that required a manual reply. See [agent compatibility](docs/FS-001/FS-001-T10.md).
3. Open the account version in **Studio → Review delivery**. Choose **Publish with DSphere…** to review the public body, applicable title and attachments, check the linked browser, explicitly choose the publishing engine and confirm permission. A scheduled approval allows submission at the chosen time. Keep this workspace open with changes saved. Jobs delayed by 30 minutes or more are blocked. Model calls may incur charges.
4. **Published posts** shows delivery outcomes and monitoring history. If the result is uncertain, paste the exact permalink for read-only verification. Reposting is locked. Use **Monitor post** or **Trends → Watch trends** for manual, hourly or daily collection. A failed read pauses the schedule and keeps prior SQLite samples. Choose **Draft** on a topic to carry its source into Studio.

**Destination support** · [Workflow guide and evidence](docs/FS-001/channels.md)

| Account | Public draft in Review | Discovery and post checks |
|---|---|---|
| Douyin and TikTok | Caption with one MP4 or MOV | Hot or Explore list and the account’s public video link |
| Facebook | Text with optional images or video | Trending section when visible and a public post link |
| Xiaohongshu | Title, note and 1–9 JPEG or PNG images | Explore topics and a public note link |
| Weixin Official Accounts | Title, body and one JPEG or PNG cover | Visible console topics and a public article link |
| X and LinkedIn | Manual export and copyable destination | Manual checks in DSphere Browser |

Use the automated profiles only with permission for the specific site and activity. Each requires a recognized account, page and controls. The app stops if it cannot verify them. A verified publication creates a post monitor. Select **Refresh** to collect the first sample. Abbreviated counts are shown as written and excluded from numerical changes and alerts. Discovery pages require a visible trends list. A general feed is insufficient.

The existing mastodon.social and bsky.app profiles remain available. The 60-platform directory includes services without automation. Verification used a local model and real DSphere Browser on disposable pages with simulated Work accounts. Live platform compatibility is unconfirmed.

![Published posts from the local DSphere integration test](docs/FS-001/desktop/channel-published.png)

[View the trends screen](docs/FS-001/desktop/channel-trends.png) · [Local workspace implementation](docs/FS-001/implementation.md)

Run `pnpm lint`, `pnpm test` and `pnpm smoke` for local checks. Use `pnpm run pack` and `pnpm smoke:packaged` to build and check an unpacked app for this computer.

![Media designer in the running desktop preview](docs/FS-001/desktop/media.png)

## Why DSphere Browser

We chose DSphere Browser because it’s easy to use and gives us the best experience for keeping accounts separate while managing several brands on one computer.

Imagine you manage two brands on the same platform. You can keep both signed in, choose the account for each post and switch between them without repeatedly signing out. DSphere keeps [each account in its own browser session](https://www.dsphereai.com/en/home.html). FreeSocial will show the platform logo and account name at approval and check the active identity again before publishing.

**Security is a deciding factor.** We consider DSphere the most secure AI browser for this workflow. That’s our project’s assessment, based on the [session isolation and access controls DSphere describes](https://www.dsphereai.com/en/features.html). DSphere says it [encrypts saved passwords and keeps them out of the agent’s reach](https://www.dsphereai.com/en/home.html). We haven’t independently ranked browser security across the market.

[Download DSphere Browser](https://work.dsphereai.com/download/index.html) · [View the setup guide](docs/FS-001/setup.md)

## Social data flow

**DSphere Browser → dsphere-agent MCP → validation → local SQLite → desktop views**

Scrape permitted pages for social profiles, posts, comments, trends, engagement and publication evidence. When collection is unavailable, show the last committed sample and its age, or mark the data unavailable. No external analytics feeds or report imports. Work Portal account administration remains a separate DSphere capability.

## Desktop designs

[High-resolution gallery and editable SVGs](docs/FS-001/design/README.md) · Eleven English and six Simplified Chinese views in macOS and Windows editions, each exported at 3840 × 2400.

![FreeSocial desktop Studio on macOS](docs/FS-001/design/studio-macos.png)

## Explore setup in the design prototype

Open the [desktop prototype](docs/FS-001/studio.html). The sidebar includes three separate [setup pages](docs/FS-001/setup.md).

| Page | What to try |
|---|---|
| [Local agents](docs/FS-001/design/local-windows.png) | Search 47 [agent and variant entries](docs/FS-001/local-agents.json). Inspect the logo, sample version, installation status and official setup URL. |
| [LLM providers](docs/FS-001/design/providers-macos.png) | Search 20 [providers](docs/FS-001/providers.json), choose a service region and review the base URL, model logos, identifiers and API key portal. Preview a selection in Studio. |
| [DSphere Browser](docs/FS-001/design/browser-windows.png) | Try seven simulated detection results. Switch OS frames to view the corresponding installation guide. |

The prototype uses sample results, offline catalogs and copyable links. It does not inspect this computer, accept credentials or install software.

## Explore the account design

Open **Accounts → Add account** (账号管理 → 添加账号) in the [desktop prototype](docs/FS-001/studio.html). Search 60 built-in platforms by name, alias or domain. For example, search 小红书, REDnote or xiaohongshu.com. Select a platform to fill the logo, official website and identifier prompt. Enter a display name and public handle or ID, save, then choose **Use in Studio**. This works without a Work Portal account.

Local entries are unverified. Live use requires an explicit DSphere link, a verified identity and permission for that operation. The prototype holds account entries in memory. The desktop client stores them in SQLite. See the [English screen](docs/FS-001/design/accounts-macos.png) and [中文界面](docs/FS-001/design/accounts-zh-windows.png).

Choose **Accounts → Preview sync** (账号管理 → 预览同步) to compare FreeSocial and DSphere Work Portal side by side in the same list. Review pulls, pushes and conflicts, then apply only the changes you select. Unlinked local accounts stay private. The [sync preview](docs/FS-001/design/accounts-preview-macos.png) uses fictional records.

## Recognize accounts, agents and models

Every account name appears beside its platform logo. Every named agent and LLM appears beside its own logo, from [settings](docs/FS-001/design/agents-windows.png) to [post approval](docs/FS-001/design/publish-macos.png), receipts and monitoring. Custom profiles use distinct local marks. Logos work offline.

## Try the design

Open the [interactive desktop mockup](docs/FS-001/studio.html) locally. Use the operating system name in the status bar to switch frame styles. Drag the navigator and inspector dividers. Switch between LinkedIn, TikTok, Douyin, Facebook and X. Edit a version, select a writing engine, then choose **Review delivery**. Select two destinations and prepare their manual checklists. Return to the editor and change one version to see its checklist invalidated.

Use the language control in the status bar for **English / 简体中文**. Draft content and account names stay in their original languages.

- In **Review → Try DSphere publishing**, simulate a connection, select an agent or LLM per post, approve the example and verify its receipt.
- In **Published posts**, compare reads, views, comments, likes, shares and saves. Inspect unread comments, pause monitoring or try a sample refresh.

Open **Connections** for a separate simulation of a DSphere draft request that times out. Use **Check saved drafts** to resolve it without submitting again.

The prototype uses fictional data held in memory. Reloading resets the session. It makes no network requests, accepts no keys, launches no agents and publishes nothing.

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
