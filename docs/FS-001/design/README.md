# FreeSocial • Desktop design

**FS-001 · 0.8**   Eleven English and six Simplified Chinese views, each with macOS and Windows versions. PNGs are 3840 × 2400. SVG sources use a 1600 × 1000 logical canvas with editable text and vector shapes. Type can vary by locally available fonts. The static screens show the intended product. The [interactive study](../studio.html) simulates a subset using fictional data.

| Window | macOS | Windows | Review focus |
|---|---|---|---|
| Local agents | [PNG](local-macos.png) · [SVG](local-macos.svg) | [PNG](local-windows.png) · [SVG](local-windows.svg) | Check detected versions, install states and the official setup guide. |
| LLM providers | [PNG](providers-macos.png) · [SVG](providers-macos.svg) | [PNG](providers-windows.png) · [SVG](providers-windows.svg) | Choose an endpoint, model ID and matching key portal. |
| DSphere Browser | [PNG](browser-macos.png) · [SVG](browser-macos.svg) | [PNG](browser-windows.png) · [SVG](browser-windows.svg) | Diagnose browser readiness and follow installation steps. |
| 本地智能体 | [PNG](local-zh-macos.png) · [SVG](local-zh-macos.svg) | [PNG](local-zh-windows.png) · [SVG](local-zh-windows.svg) | 核对版本、安装状态和官方安装入口。 |
| 模型提供商 | [PNG](providers-zh-macos.png) · [SVG](providers-zh-macos.svg) | [PNG](providers-zh-windows.png) · [SVG](providers-zh-windows.svg) | 选择服务区域、模型和密钥申请地址。 |
| DSphere 浏览器 | [PNG](browser-zh-macos.png) · [SVG](browser-zh-macos.svg) | [PNG](browser-zh-windows.png) · [SVG](browser-zh-windows.svg) | 查看检测结果和系统安装步骤。 |
| Accounts | [PNG](accounts-macos.png) · [SVG](accounts-macos.svg) | [PNG](accounts-windows.png) · [SVG](accounts-windows.svg) | Search the embedded directory, confirm the logo and URL, then add a local account. |
| Accounts · Preview sync | [PNG](accounts-preview-macos.png) · [SVG](accounts-preview-macos.svg) | [PNG](accounts-preview-windows.png) · [SVG](accounts-preview-windows.svg) | Review Work Portal updates and resolve conflicts within the same roster. |
| 账号管理 · 预览同步 | [PNG](accounts-preview-zh-macos.png) · [SVG](accounts-preview-zh-macos.svg) | [PNG](accounts-preview-zh-windows.png) · [SVG](accounts-preview-zh-windows.svg) | 在同一列表中核对本地与工作门户的备注并解决冲突。 |
| 账号管理 · 简体中文 | [PNG](accounts-zh-macos.png) · [SVG](accounts-zh-macos.svg) | [PNG](accounts-zh-windows.png) · [SVG](accounts-zh-windows.svg) | 按名称、别名或网址搜索平台，核对标志并添加本地账号。 |
| Studio | [PNG](studio-macos.png) · [SVG](studio-macos.svg) | [PNG](studio-windows.png) · [SVG](studio-windows.svg) | Draft in context, switch channel and inspect the selected account. |
| Trends | [PNG](trends-macos.png) · [SVG](trends-macos.svg) | [PNG](trends-windows.png) · [SVG](trends-windows.svg) | Inspect DSphere collection coverage and compare time windows from SQLite. |
| Delivery review | [PNG](review-macos.png) · [SVG](review-macos.svg) | [PNG](review-windows.png) · [SVG](review-windows.svg) | Select destinations and verify exactly what each handoff contains. |
| Agents & models | [PNG](agents-macos.png) · [SVG](agents-macos.svg) | [PNG](agents-windows.png) · [SVG](agents-windows.svg) | Inspect local tools and route each creative task to a compatible engine. |
| Publish with DSphere | [PNG](publish-macos.png) · [SVG](publish-macos.svg) | [PNG](publish-windows.png) · [SVG](publish-windows.svg) | Select a publishing agent or LLM per post and verify the browser path. |
| Published posts | [PNG](monitor-macos.png) · [SVG](monitor-macos.svg) | [PNG](monitor-windows.png) · [SVG](monitor-windows.svg) | Check reads, likes, comments, shares, saves and collection coverage. |
| 已发布内容 · 简体中文 | [PNG](monitor-zh-macos.png) · [SVG](monitor-zh-macos.svg) | [PNG](monitor-zh-windows.png) · [SVG](monitor-zh-windows.svg) | Inspect Chinese controls with original English content preserved. |

## Window behavior

- Keep an OS-owned frame, keyboard accelerators, window menu, system dialogs and normal close, minimize and maximize behavior. On macOS use the native title bar, application menu and Command shortcuts. On Windows use the system caption buttons, a window menu, Ctrl shortcuts and native window snapping. The drawn controls in the mockups only illustrate placement.
- Use one window per brand by default. A new window must explicitly bind to a workspace. Restore window bounds, selected document, panel width and scroll position per workspace. Clamp restored bounds to visible displays. Recheck identity and approval after restoring.
- Left pane holds workspace tools and a campaign tree. Center tabs hold documents or tools. The inspector follows the current selection. The bottom bar reports save state, local time zone, DSphere connection and background work. Keep these visible even when a job runs in a different document.
- Use draggable splitters and keyboard-resizable separators. Allow hiding either side pane. At narrow widths hide the inspector first and reopen it on demand. Let tables scroll within their pane. Keep warnings and the active account visible before any effect. Preserve platform focus order, right-click menus, drag-and-drop imports, keyboard table selection, undo and redo. Double-click a table row to inspect it. No shortcut can bypass approval.
- Use window-modal sheets for consequential actions, system file pickers for import and export, and nonmodal progress in the status area. Closing the last window and quitting the runtime are distinct operations. Show the consequences for pending local jobs. Never imply a reminder has published content.

| Element | Reference dimensions in logical pixels |
|---|---|
| Frame and toolbar | Native Windows title area illustrated at 29, toolbar 56, document tabs 42, status bar 34 |
| Panes at 1600 wide | 250 navigator, 940 content, 410 inspector. Preserve usable editor space before showing all panes. |
| Typography | System UI 13–16, article text 20, source heading 43. Support system scaling, keyboard focus, localized strings and IME input. |
| Controls | Compact rows, 30–34 high inputs, small corner radii, thin separators, selected blue with text and icon cues. |
| Color | Primary action #285ED5, selection #E5EDFF, navigator #EEF0F3, canvas #FFFFFF, text #20232B. Verify contrast in both OS themes before release. |

In the interactive study, use the English / 简体中文 control to switch the interface language without changing the content. Use the platform label at bottom right to switch frame treatments. Drag a divider or focus it and press an arrow key. Cmd/Ctrl + Enter opens Review. Cmd/Ctrl + backslash toggles the navigator. Cmd/Ctrl + Shift + I toggles the inspector where the host permits it. Use the toolbar buttons if a host captures a shortcut.

## Identity design

Keep an 18–20 px logo beside each account, agent and LLM name with a 6–8 px gap. Never hide the mark to fit a narrow cell. Truncate the text with an accessible full label and a logo-bearing detail view. A workspace avatar represents the brand. Each social account uses its own platform mark. Present identical names with distinguishing text. Reserve space for the logo before text loads. Never put a remote request on this display path.

Use the same logo in the open menu, selected row, action summary and resulting history. The sample custom text model and its identifier share a purple mark. The separate publishing model has a teal mark. A local terminal mark identifies the custom command. The fictional test service uses a T tile. These are illustrative profiles. See Asset notes below for third-party artwork.

## Window previews

### Local agents

![Local agent inventory on Windows](local-windows.png)

### LLM providers

![Regional provider settings on macOS](providers-macos.png)

### DSphere Browser

![DSphere detection and installation on Windows](browser-windows.png)

### Accounts

![Add an account on macOS](accounts-macos.png)

Use **Preview sync** to compare remarks directly in this account list. Keep the Accounts tab selected while resolving differences.

![Work Portal changes inside Accounts](accounts-preview-windows.png)

### 账号管理 · 简体中文

![在 Windows 上添加账号](accounts-zh-windows.png)

### Studio

![Studio desktop design](studio-macos.png)

### Trends

![Trends desktop design](trends-macos.png)

### Delivery review

![Delivery review desktop design](review-windows.png)

### Agents & models

![Agents & models desktop design](agents-windows.png)

### Publish with DSphere

![Publish with DSphere desktop design](publish-windows.png)

### Published posts

![Published posts desktop design](monitor-macos.png)

### 已发布内容 · 简体中文

![已发布内容 · 简体中文 desktop design](monitor-zh-windows.png)

## Asset notes

The [DSphere Browser](https://www.dsphereai.com/en/home.html) app mark comes from the installed macOS application icon. The prototype and window exports embed the same local 128 px artwork. Confirm redistribution rights before packaging.

The [agent catalog](../local-agents.json) and [provider catalog](../providers.json) contain offline artwork. Keys identify the corresponding monochrome SVG under the Lobe Icons package listed below, with local color treatment. The Atlassian mark uses Simple Icons. Some entries use their publisher’s mark. Fourteen use locally drawn letter tiles pending review. These are identified by the `monogram` field. Check artwork, naming and permitted use before distribution. Keep license notices with exported bundles.

The [platform directory](../platforms.json) includes logo paths, brand references, website defaults and localized names. Platform artwork and the Claude Code mark use [Simple Icons 16.31.0](https://github.com/simple-icons/simple-icons/tree/16.31.0) with local styling. The design uses a locally drawn LinkedIn tile and a shared musical-note silhouette for Douyin and TikTok with separate names and domains. Review the [Simple Icons disclaimer](https://github.com/simple-icons/simple-icons/blob/16.31.0/DISCLAIMER.md) and [LinkedIn brand guidance](https://brand.linkedin.com/) when preparing release assets.

The [Codex](https://icons.lobehub.com/icons/codex) and [Gemini CLI](https://icons.lobehub.com/icons/geminicli) shapes come from [Lobe Icons](https://github.com/lobehub/lobe-icons), package `@lobehub/icons-static-svg` 1.107.0, recolored for this design. The following notice covers those assets. Third-party brand marks remain subject to their respective owners' terms. Review logo usage before distributing the planned MIT project.

```text
MIT License

Copyright (c) 2023 LobeHub

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
