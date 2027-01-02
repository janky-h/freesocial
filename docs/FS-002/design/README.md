# FreeSocial 2.0 • High-Resolution Product UI Design (FS-002)

**FS-002 · 1.0 · Proposed**   Eleven **3840 × 2400** (2.4× Retina HiDPI on a `1600 × 1000` logical desktop canvas) high-resolution screens and an [interactive clickable desktop prototype](prototype.html), built directly on the **actual currently shipped FreeSocial desktop shell** (`src/renderer/src/main.tsx` + `src/renderer/src/theme.css` `ework` neutral design system) rather than the legacy FS-001 3-pane mockup.

- **Linked PRD**: [FS-002 Product Requirements Document](../product.md)
- **Interactive Studio**: Open [prototype.html](prototype.html) in any browser to click between all 8 views, toggle **English / 简体中文**, and switch **Light / Dark** themes live.

---

## High-Resolution Screen Index (3840 × 2400 PNG)

| # | Screen | High-Res PNG | Focus & Key Capabilities |
|---|---|---|---|
| 01 | **Dashboard · Today Command Center** | [01-dashboard-today.png](01-dashboard-today.png) | Action-first morning briefing: *Needs You* priority stack (Risk comment, Auth-wall pause, Purchase leads), *Due Today* timeline, Account Totals & Platform Breakdown bars, *Yesterday's Movers*. |
| 02 | **Content → Campaigns (1→N Matrix)** | [02-campaigns-matrix.png](02-campaigns-matrix.png) | Master Source Brief (`v4`) + side-by-side Douyin, Xiaohongshu, Weixin Official & X adaptations, deterministic Brand Playbook ad-law forbidden-word lint with 1-click fix, separate Manual Export card for X. |
| 03 | **Content → Assets & Native Packagers** | [03-assets-packager.png](03-assets-packager.png) | Immutable local Workspace Asset Library with usage-lock badges + interactive 9:16 Douyin/TikTok UI safe-zone inspector, subtitle check, cover frame picker & codec validator (plus XHS Cards & Weixin HTML tabs). |
| 04 | **Comments Inbox · Intent Triage & Reply Drawer** | [04-inbox-triage-reply.png](04-inbox-triage-reply.png) | Local AI comment triage (`Risk`, `Leads`, `FAQ`), Comment-to-Content Flywheel banner, and floating `R28` right-side Reply drawer with Brand Playbook FAQ #4 context preview and individual DSphere send confirmation. |
| 05 | **Analytics & Benchmarks** | [05-analytics-benchmarks.png](05-analytics-benchmarks.png) | Strict SQLite attribution separating video views, article reads, and saves (`—` for hidden values), Golden-Window velocity curve (`+2h → +7d` vs. 30d median), Content Pillar attribution, and isolated Competitor Watchlists. |
| 06 | **Brand Playbook (Brand Brain)** | [06-brand-playbook.png](06-brand-playbook.png) | Workspace-scoped voice/persona, weekly pillar mix, deterministic platform forbidden-word rules, verified Product Fact Sheet, and FAQ reply snippets feeding Content, Campaigns, and Inbox. |
| 07 | **Schedule · Editorial Calendar & Slots** | [07-schedule-calendar.png](07-schedule-calendar.png) | Visual 7-day calendar with recurring posting slots, verified/approved/draft/manual chips, staggered matrix rollout strip (`+0m` → `+15m`), and re-approval notice on drag reschedule. |
| 08 | **Operator Playbooks (Approval-Gated)** | [08-operator-playbooks.png](08-operator-playbooks.png) | Multi-step Morning Briefing, Trend-to-Campaign Pitch, and Golden-Window Tracker pipelines showing explicit `✋ Pause for Human Approval` gates before any external write. |
| 09 | **Dashboard · Dark Mode** | [09-dashboard-dark.png](09-dashboard-dark.png) | Full dark theme (`#151517` base, `#1B1B1C` sidebar, `#202022` cards, high-contrast ink-white primary CTAs and platform bars). |
| 10 | **控制台 · 今日工作台 (简体中文)** | [10-dashboard-today-zh.png](10-dashboard-today-zh.png) | Full Simplified Chinese UI localization with independent brand & platform content preserved. |
| 11 | **内容企划 · 一源多端矩阵 (简体中文)** | [11-campaigns-matrix-zh.png](11-campaigns-matrix-zh.png) | Simplified Chinese 1-to-N Campaign Matrix with Chinese ad-law compliance highlighting (`最保冷` → `长效保冷`) and independent English X manual export preserved. |

---

## Design Tokens & Layout Alignment (Matches Shipped App)

- **Shell Geometry**: `236px` collapsible sidebar (`#F9FAFB` light / `#1B1B1C` dark), `50px` top bar with breadcrumb + SQLite freshness pill + `Tray active` + DSphere Browser status pill, centered `1260px` `.viewInner` content canvas, bottom workspace switcher (`Harbor Roast`).
- **Cards & Drawers**: `16px` card radius, `1px` (`0.5px` Retina) hairline borders (`rgba(0,0,0,0.08)` light / `rgba(255,255,255,0.10)` dark), floating `R24–R28` right-side sheet drawers (`520px`) with subtle backdrop scrim for consequential review/reply flows.
- **Identity & Provenance Compliance**: Uses bundled vector logos from [platforms.json](../../FS-001/platforms.json), [local-agents.json](../../FS-001/local-agents.json), `freesocial-logo.png`, and `dsphere.png`. Every account name carries its adjacent platform logo; every agent/LLM carries its adjacent engine mark; every data widget displays SQLite collection provenance and preserves missing (`—`) vs. zero (`0`).

---

## Visual Previews

### 01 · Dashboard · Today Command Center
![Dashboard Today Command Center](01-dashboard-today.png)

### 02 · Content → Campaigns (1-to-N Matrix)
![Campaigns 1-to-N Matrix](02-campaigns-matrix.png)

### 03 · Content → Assets & Native Packagers
![Assets and Native Packagers](03-assets-packager.png)

### 04 · Comments Inbox · Intent Triage & Reply Drawer
![Comments Inbox Triage and Reply Drawer](04-inbox-triage-reply.png)

### 05 · Analytics & Benchmarks
![Analytics and Benchmarks](05-analytics-benchmarks.png)

### 06 · Brand Playbook (Brand Brain)
![Brand Playbook](06-brand-playbook.png)

### 07 · Schedule · Editorial Calendar & Slots
![Editorial Calendar](07-schedule-calendar.png)

### 08 · Operator Playbooks (Approval-Gated)
![Operator Playbooks](08-operator-playbooks.png)

### 09 · Dashboard · Dark Mode
![Dashboard Dark Mode](09-dashboard-dark.png)

### 10 · 控制台 · 今日工作台 (简体中文)
![Dashboard Today Simplified Chinese](10-dashboard-today-zh.png)

### 11 · 内容企划 · 一源多端矩阵 (简体中文)
![Campaigns Matrix Simplified Chinese](11-campaigns-matrix-zh.png)
