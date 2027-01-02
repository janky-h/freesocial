# FS-001 • Desktop setup

**Design 0.9**   Open **Agents & models** (智能体与模型) to switch between **Local agents** (本地智能体) and **LLM providers** (模型提供商). Browser setup has its own **DSphere Browser** (DSphere 浏览器) page. All setup views work without an open document, a connected browser or credentials.

The [prototype](studio.html) uses fictional status and version fixtures. URLs can be selected and copied offline. It cannot scan files, launch programs, receive keys, install components or verify a connection. The desktop workflows below describe intended behavior.

## Local agents

[Windows design](design/local-windows.png) · [中文版](design/local-zh-macos.png) · [47 agent and variant entries](local-agents.json)

1. Restore the device inventory from SQLite and check local installations in the background at startup. Keep search and navigation available. **Scan again** refreshes the inventory. A failed refresh leaves the previous results visible with their timestamp. Keep last known paths and versions when a tool disappears.
2. Highlight detected agents in green and list them first. Use the full available width. Open a details drawer only when an operator clicks a row or activates it with the keyboard. Show the full official download or installation URL, **Copy URL**, **Open official guide**, OS-specific instructions, path origin and any prerequisite. For a package-manager-only tool, link to the publisher's installation guide. Never guess a binary or execute a downloaded command.
3. Installation is manual. Verify host OS and architecture support. Follow the publisher’s instructions, return, and scan again. For a new or changed executable, show its origin before offering an explicit bounded version check. Do not start an interactive session during detection. Prefer trustworthy package metadata when available. On ambiguous paths, show the alternatives and require a selection.
4. Sign in to the chosen tool separately. Review adapter support, allowed inputs and permissions in **Agents & models**. A version result cannot authorize browser work. A tool that cannot enforce the DSphere boundary remains manual.

| Installation evidence | Visible result | Recovery |
|---|---|---|
| Never scanned or incomplete | Unchecked or stale · last checked time | Scan again |
| Completed scan with no match | Not detected · version unavailable | Select path or follow official guide |
| File found, version probe declined or failed | Detected · version unknown | Review origin, then retry intentionally |
| Valid package or probe evidence | Installed · observed version | Review readiness, sign-in and restrictions |
| Multiple candidates or wrong OS | Choose path or unsupported | Show provenance and platform guidance |
| Shared feature, variant or legacy entry | Parent, variant or legacy name | Inspect the owning tool and publisher guidance before making changes |

Keep actual versions out of the immutable catalog. Store observations by host and installation identity, separately from brand-scoped approvals. Never report a catalog version as installed. The example directory has 47 records including variants and legacy names. Fourteen entries currently use locally designed letter marks pending approved artwork. See the [asset notes](design/README.md). The directory records the official URLs and per-entry instructions in both languages. Some destinations redirect to successor products. A redirect never silently changes a stored tool identity.

## LLM providers

[macOS design](design/providers-macos.png) · [中文版](design/providers-zh-windows.png) · [Provider metadata, logos and source URLs](providers.json)

Search by provider, Chinese name, hostname or model ID. Select the provider, then its **service region** when multiple profiles exist. The inspector updates protocol, base URL, model choices and the official key portal together. A provider may host another publisher's model. Show both identities with their respective logos in selectors, previews, history and receipts.

1. Use one of 24 endpoint presets across 20 providers, or define a custom endpoint. The bundled reference includes 49 model selections across those profiles, representing 40 distinct strings. They are dated examples from public documentation. Account, billing, region and model retirement can change actual access. Allow an exact manual model ID when supported by the adapter.
2. Resolve any workspace placeholder before enabling Test or Save. Accept a valid workspace label only at the predefined hostname position. Display the full resolved HTTPS destination. Changing provider, region, workspace, endpoint, protocol or model invalidates the previous test. Changing the destination clears any credential association. Never silently reuse a key across hosts.
3. **Get an API key** shows the official portal URL. The user creates the credential there. Do not collect the portal page, copy its contents, automate sign-in or inspect clipboard history. Pass the key through a write-only secure input to the OS vault. SQLite contains an opaque reference. Cancel leaves the previous profile untouched.
4. **Test connection** previews the destination and a minimal synthetic request. Require user action before any paid call. Validate adapter, model access and response. Distinguish invalid key, denied model, wrong region, exhausted quota, timeout and protocol mismatch. Keep edited settings on a failed test. Mark an untested profile unverified. Catalog membership cannot enable a live job.
5. Save explicitly. Keep setup separate from task defaults. A writing preview cannot select a publishing engine. Publishing always requires its own account, engine, revision and DSphere approval.

**Catalog maintenance**   Review date 2027-01-01. Each profile includes first-party documentation links. Pin reviewed updates in the application package and show changes before modifying a saved profile. Compare the [OpenAI model list](https://developers.openai.com/api/docs/models), [Claude model IDs](https://platform.claude.com/docs/en/about-claude/models/overview), [Gemini compatibility guide](https://ai.google.dev/gemini-api/docs/openai), [DeepSeek setup](https://api-docs.deepseek.com/) and [Alibaba Cloud regional configuration](https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope). Account credentials, test results and access rights cannot be shipped with the catalog.

## DSphere Browser

[Windows design](design/browser-windows.png) · [中文版](design/browser-zh-macos.png) · [Official download](https://work.dsphereai.com/download/index.html) · [Official site](https://www.dsphereai.com/)

Show the DSphere Browser logo in navigation, the page title, the tab, the instance list and the status bar. [Automatic detection](FS-001-T09.md) checks the computer and online browser instances at startup and when a browser-dependent view opens. It refreshes on focus and every 30 seconds while one of those views is visible and idle.

| Evidence | Page response |
|---|---|
| Online instances | Show their names and an Accounts shortcut. Verify the selected account separately before use. |
| Installed with no connected instance | Show the offline state and instructions to open the browser. |
| Open but not connected | Say that the browser is open and ask the user to check it for a device restriction notice or a disconnected extension. Offer no launch. |
| Browser state unclear | Explain that the check will retry and ask the user to look for a device restriction notice. Offer no launch. |
| No installation detected | Show the current operating system's installation steps and the official download URL. |
| Inconclusive | Explain that the check will retry automatically. |

Detection never installs software, opens a social page, changes an account or grants publishing permission.

## Boundary for all three views

Bundled metadata and local installation observations are configuration. All social observations still originate in authorized DSphere pages and persist in local SQLite. The desktop app displays or copies reviewed HTTPS URLs. Any automated opening uses DSphere through dsphere-agent MCP. If no browser is available, copy the official URL for manual installation. No installer or credential collection runs in the offline study.

## Desktop Settings · 1.0

The desktop shell owns one app-wide Settings page for all workspaces on this computer. Open it from Configuration or the native Settings command (Command + comma on macOS, Ctrl + comma on Windows). An open modal keeps focus. This is a desktop change only.

- Language selects English or Simplified Chinese and updates the interface and native menus immediately. Appearance selects System, Light or Dark. System follows OS changes while the app is open.
- Background System Tray Mode controls whether closing the window keeps FreeSocial available in the tray. Schedule retains the calendar, deliveries and monitors. The dashboard tray indicator opens Settings.
- Accept when the selected options are visible and keyboard accessible, existing preferences survive navigation and restart, and a failed change reports an error. Reuse the workspace language and tray operations with their global SQLite preferences and the existing local theme key. No new data collection, job dispatch or storage migration.
