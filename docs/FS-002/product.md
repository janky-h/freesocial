# FreeSocial 2.0 • Full-Featured Social Media Operation Platform PRD

**FS-002 · 1.0 · Proposed**   Authoritative product requirements document for evolving FreeSocial from a single-post publishing and monitoring desktop client ([FS-001](../FS-001/product.md)) into a closed-loop, multi-brand social media operation platform on Windows and macOS.

- **Owner**: Project Owner (product scope, release gates, exceptions) · Desktop Maintainer (shared runtime & SQLite contracts) · Feature Owners (module behavior & regression coverage)
- **Design Companion**: [High-Resolution Product UI Design](design/README.md) · [Interactive Desktop Prototype](design/prototype.html)
- **Baseline**: [FS-001 Product Brief](../FS-001/product.md), [Architecture](../FS-001/architecture.md), [Data Contract](../FS-001/data.md), [Implementation Record](../FS-001/implementation.md)

---

## 1. Executive Summary & Strategic Goal

FreeSocial 0.6–1.x proved the foundational architecture: local-first SQLite state, isolated multi-brand workspaces, DSphere Browser (`dsphere-agent` MCP) session isolation, Work Portal sync, batch post queuing, daily post/profile scraping, and exact-thread AI-assisted comment replies.

However, daily social media operations require more than isolated publish and reply actions. Operators currently manage brand rules in separate docs, adapt multi-channel copies manually, re-import assets per post, visually scan raw comment lists to spot leads or complaints, and lack campaign-level attribution or benchmark intelligence.

**FS-002 closes the complete daily social operation loop** while preserving every non-negotiable FreeSocial architectural invariant:

```text
Brand Playbook & Benchmarks ──► Campaign 1-to-N Matrix & Asset Hub ──► Verified DSphere Publishing
             ▲                                                                    │
             │                                                                    ▼
  SQLite Reports & Content ◄── Audience Intent Triage & FAQ CRM ◄── Golden-Window & Post Analytics
          Flywheel                   (Comments & Replies)                  (Local SQLite)
```

### Target Persona & Operating Envelope
- **Primary user**: Solo creator, growth operator, or small brand manager operating 2–15 social accounts across 1–5 brands on one macOS or Windows desktop.
- **Core promise**: Cut daily multi-platform operation overhead from ~3 hours to under 30 minutes of human review—without ever handing publishing autonomy or account credentials to an opaque cloud SaaS.
- **Out of scope for FS-002**: Cloud multi-user live co-editing, mobile companion apps, paid ad-buying consoles, full nonlinear video timeline editing, direct social network APIs, or unattended publishing without an operator-selected agent/LLM and explicit approval.

---

## 2. Non-Negotiable Product Invariants (Inherited & Enforced)

Every FS-002 capability MUST uphold the rules in [AGENTS.md](../../AGENTS.md) and [FS-001](../FS-001/product.md):

1. **DSphere-Only External Boundary**: All external social reads (profiles, posts, comments, trends, competitor/benchmark public pages) and writes (drafts, publications, replies) run exclusively through `dsphere-agent` MCP in DSphere Browser. Zero social APIs, CSV metric imports, direct HTTP scrapers, or fallback engines.
2. **Selected-Engine Publishing & Reply Mandate**: Every published post (including campaign batch items, calendar slots, staggered matrix items, and scheduled posts) and every sent reply MUST be driven by the operator-selected local agent or LLM through `dsphere-agent` MCP in DSphere Browser, backed by a fresh per-item approval snapshot. Playbooks automate preparation and read-only collection, never unapproved submission.
3. **Local SQLite as Single Source of Truth**: Every dashboard, attribution chart, benchmark comparison, triage tag, and generated review report reads exclusively from committed local SQLite rows with explicit provenance, timestamps, and coverage. Never fabricate metrics; never convert missing/hidden values into `0`; never sum distinct metric definitions (e.g., article reads vs. video views).
4. **Universal Identity Pairing**: Every displayed social account name or handle MUST appear adjacent to its platform logo from [platforms.json](../FS-001/platforms.json). Every named local agent or LLM model MUST appear adjacent to its own logo. Browser controls carry the DSphere Browser logo.
5. **Bilingual by Construction (`en` / `zh-CN`)**: All new surfaces, drawers, playbooks, compliance warnings, triage badges, reports, and accessibility labels ship in English and Simplified Chinese. Switching UI locale never mutates user drafts, brand playbooks, platform content, timestamps, or approvals.
6. **Reconciliation Over Replay**: An uncertain external dispatch locks resubmission and enters read-only verification. Exports remain strictly separate from verified publications.

---

## 3. Information Architecture & Navigation (Built Directly on Current Desktop Shell)

FS-002 evolves **directly from the currently built desktop app** (`src/renderer/src/main.tsx` + `theme.css` `ework` neutral design system)—NOT the legacy FS-001 3-pane mockup. It preserves the exact current macOS/Windows window chrome (`236px` `#F9FAFB` sidebar, top header with breadcrumb + active jobs + `Tray active` + DSphere Browser status pill, centered `.viewInner` canvas, ink-black primary buttons, hairline `0.5px` cards, bottom workspace switcher, and floating `R28` right-side drawers), expanding the existing 3 navigation groups cleanly:

| Group | Route | Purpose | Evolution from Current Built App |
|---|---|---|---|
| **Primary CTA** | `+ Queue post` / `+ Campaign` | Quick single-post drawer or 1-to-N Campaign workspace | Keeps existing `+ Queue post` bar + quick campaign launch |
| **Operations (`自动化操作`)** | **Dashboard** (`控制台`) | Upgraded into **Today Command Center** on top of existing Account Growth & Connected Accounts cards: adds *Needs You* alerts, *Due Today* timeline, and *Playbook quick runs* | Evolves existing `Dashboard.tsx` |
| **Operations (`自动化操作`)** | **Content** (`内容库`) | Evolves per-session Content Chat + folder artifacts into **Campaigns & Content** (tabs: `Chat sessions` · `Campaigns 1→N` · `Assets & Packagers`) | Evolves existing `Content.tsx` |
| **Operations (`自动化操作`)** | **Publish Queue** (`发布队列`) | Batch & staggered matrix queue, pre-flight compliance status, drafts, verified links & reconciliation | Evolves existing `Queue.tsx` |
| **Operations (`自动化操作`)** | **Schedule** (`调度计划`) | Visual Week/Month Editorial Calendar with recurring posting slots, drag-and-drop re-approval, plus List view | Evolves existing `ScheduleCalendar.tsx` |
| **Monitoring (`数据监测`)** | **Posts** (`已发布内容`) | Offline post catalog & Post details subpage + Golden-Window velocity curve & campaign/pillar attribution | Evolves existing `Posts.tsx` |
| **Monitoring (`数据监测`)** | **Analytics & Benchmarks** (`数据与对标`) | Campaign & content-pillar attribution, Competitor/Benchmark Watchlists, One-Click Weekly/Monthly Review Reports | **New** screen in Monitoring |
| **Monitoring (`数据监测`)** | **Trends** (`趋势监测`) | Permitted DSphere trend boards with Brand Playbook fit score & 1-click "Start Campaign" | Evolves existing `Trends.tsx` |
| **Monitoring (`数据监测`)** | **Comments Inbox** (`评论收件箱`) | Local AI Intent & Risk Triage (`Lead` / `Risk` / `FAQ` / `Praise`), Brand FAQ-grounded reply drawer, *Audience Questions* flywheel | Evolves existing `Social.tsx` Inbox |
| **Configuration (`配置`)** | **Brand Playbook** (`品牌大脑`) | Workspace brand voice, product facts, platform compliance forbidden words, content pillars, hashtag sets & FAQ snippets | **New** screen in Configuration |
| **Configuration (`配置`)** | **Playbooks** (`自动化剧本`) | Approval-gated multi-step routines (*Morning Briefing*, *Trend-to-Campaign*, *Golden-Window Check*) | **New** screen in Configuration |
| **Configuration (`配置`)** | **Accounts** · **Agents & models** · **DSphere Browser** · **Settings** | Existing screens + per-operation platform capability parity matrix & workspace backup/handoff in Settings | Preserves & extends existing screens |

---

## 4. Feature Specifications

### 4.1 Today — Daily Operational Command Center (`today`)

**Job to be done**: At 09:00, an operator opens FreeSocial and needs to know within 10 seconds what is broken, what is shipping today, which audience messages need immediate action, and what moved yesterday.

**Key capabilities**:
1. **Needs You Priority Stack** (sorted by severity: Blocking → Urgent Community → Pending Decision):
   - *Delivery & Session Exceptions*: Auth-wall pauses (`needs_user`), expired DSphere sessions, uncertain post/reply outcomes awaiting read-only verification, overdue local schedules.
   - *Urgent Audience Alerts*: Newly triaged **Negative/Risk** comments and high-intent **Purchase/Lead** comments with direct "Open reply drawer" jump.
   - *Unapproved Due Soon*: Campaign items scheduled within 4 hours that still await final approval or whose content changed after prior approval.
2. **Due Today Timeline**: Compact chronological list of today's scheduled posts and recurring syncs in the workspace time zone, displaying platform logo + account name, campaign pillar tag, delivery mode (`Publish` / `Draft` / `Manual export`), selected publishing engine logo + name, and status pill.
3. **Yesterday's Movers**: Compact SQLite-backed cards highlighting top-performing post delta, 24h follower net change across confirmed accounts, and top newly collected trend signal—each displaying exact collection age and never fabricating deltas when baseline readings are absent.
4. **One-Click Playbook Strip**: Quick-launch triggers for configured routines (e.g., *Run Morning Sync & Triage*, *Check Trend Watchlist*), opening the non-blocking right-side live progress drawer with DSphere preview.

**Empty / Degraded states**:
- Offline or DSphere disconnected: Displays last committed SQLite state with clear stale timestamps; browser-dependent buttons disable with direct link to DSphere Browser setup.
- First-time workspace: Shows a 3-step guided checklist (*Connect DSphere Browser → Bind first account → Set up Brand Playbook*).

---

### 4.2 Brand Playbook — Per-Workspace Brand Brain (`playbook`)

**Job to be done**: Stop repeating brand tone, product specs, compliance prohibitions, and FAQ answers in every chat prompt or reply draft.

**Data model (Local SQLite, workspace-scoped, revisioned)**:
- **Identity & Positioning**: Brand summary, target audience personas, tone sliders/descriptors (e.g., *Warm & practical*, *No hype*), preferred writing language(s) independent of UI locale.
- **Product & Offer Fact Sheet**: Structured key-value facts (pricing tiers, shipping/service hours, official links, key differentiators) tagged with `verified_at` so AI agents cite accurate facts instead of hallucinating.
- **Platform Compliance & Prohibition Rules**: Workspace-level and platform-specific forbidden terms/patterns (e.g., Xiaohongshu/Douyin ad-law absolutes such as "第一/最/国家级", off-platform diversion triggers, required commercial disclosure phrases). Runs deterministically in the local runtime before any AI or browser call.
- **Content Pillars & Hashtag Sets**: Named pillars (e.g., `Product Tutorial`, `Behind the Scenes`, `Customer Story`, `Industry Trend`) with target weekly mix percentage and platform-specific `#tag` bundles.
- **FAQ & Approved Reply Snippets**: Structured Q&A pairs for Comments Inbox grounding; AI reply generation explicitly cites which FAQ snippet was used and shows it in the pre-send context preview.

**Governance rules**:
- Editing the Brand Playbook increments `playbook_revision` and never silently mutates already-approved deliveries.
- Outbound AI context previews explicitly show which Brand Playbook sections are attached before sending to a configured LLM/local agent.

---

### 4.3 Campaigns — 1-to-N Multi-Channel Content Matrix (`campaigns`)

**Job to be done**: Turn one source idea, field note, or Content Chat session into native, compliant posts across 3–6 accounts in under 15 minutes, then review and approve them as a coordinated batch.

**Core workflow**:
1. **Source Brief & Context**: Create a campaign with title, content pillar, optional source URL (from Trends, Competitor Benchmark, or Comment Flywheel), attached Content Chat session, and master copy/outline.
2. **1-to-N Channel Variant Matrix**: Select target accounts from the active brand. For each account, the operator can **Generate native adaptation** with a chosen writing engine (guided by Brand Playbook + platform limits in [channels.md](../FS-001/channels.md)):
   - *Douyin / TikTok*: Hook line, short caption (≤1,000 / 2,200 chars), hashtags, cover frame, MP4/MOV requirement.
   - *Xiaohongshu*: ≤20-char hook title, ≤1,000-char structured note, 1–9 images (3:4), topic tags.
   - *Weixin Official Accounts*: ≤64-char title, rich editorial article (compatible with `$weixin-editorial` styling), inline images, cover image, draft-box staging option.
   - *Facebook / X / LinkedIn*: Localized copy, media limits, and explicit **Manual export package** route for restricted platforms (X, LinkedIn).
3. **Independent Child Revisions**: Editing a source brief marks derived variants as `Source updated (v3 → v4)` without overwriting human edits; operator reviews a diff before applying any update.
4. **Deterministic Pre-Flight Compliance & Readiness Gate**: Each channel card displays live pass/warn/block checks:
   - Character/title limits & media count/format/size
   - Brand Playbook forbidden-word scanner (highlights exact offending phrase with 1-click jump)
   - Account DSphere session freshness & operation capability (`Publish` vs. `Draft` vs. `Manual only`)
   - Bound publishing engine availability (explicitly separate from writing engine)
5. **Batch & Staggered Review Drawer**: Approve selected compliant channels in one unified review sheet showing exact per-account text, media, publishing engine logo, DSphere instance, schedule time (including optional **Stagger rollout**, e.g. `+15 min` between matrix accounts), and explicit permission checkbox. Manual-only channels stay in a separate **Export manual package** section and never join the DSphere publish action.

---

### 4.4 Asset Hub & Platform-Native Packagers (`assets`)

**Job to be done**: Reuse brand media effortlessly and package assets to each platform's visual rules before uploading through DSphere Browser.

**Key capabilities**:
1. **Workspace Asset Library**: Local SQLite-chunked (or verified immutable local references per [architecture.md](../FS-001/architecture.md)) media repository with grid/list toggle, tags, aspect-ratio badges, rights/attribution notes, and usage reference count ("Used in 3 campaigns" — blocks accidental deletion of referenced assets).
2. **Three Built-In Native Packagers**:
   - **Weixin Editorial Packager**: Formats Markdown/draft articles using `$weixin-editorial` design presets (clean white theme, callout blocks, section dividers, inline image placement) + generates a matching white-theme cover image by default; preserves exact wording unless edits are requested.
   - **Xiaohongshu 3:4 Carousel Packager**: Turns a campaign outline into 1–9 clean 3:4 swipe cards (title cover + structured content slides + CTA end card) with typography presets and brand color accent, rendered locally to PNG.
   - **Short-Video Packaging Inspector (Douyin / TikTok)**: Extracts candidate cover frames locally, overlays the platform's **9:16 UI Safe Zone** (showing right-side action rail and bottom caption/music bar so titles never get covered), previews SRT subtitles, and validates MP4/MOV codec, resolution, duration, and 48 MiB ceiling.
3. **Opt-In AI Media Generation Hook**: When a user configures an image/video provider, allow generating a cover or visual asset from a prompt with upfront provider destination, asset transmission consent, and cost estimate. Original files remain immutable; all outputs save as versioned derivatives.

---

### 4.5 Deep Platform Parity & Editorial Calendar (`calendar`)

**Job to be done**: Visualize and control multi-brand publishing cadences across weeks while maintaining airtight DSphere execution safety.

**Key capabilities**:
1. **Visual Week & Month Editorial Calendar**: Displays scheduled deliveries, platform drafts, manual reminders, and recurring sync runs across the active brand (or "All brands" read-only overview with explicit workspace-switch before editing). Every calendar chip shows platform logo + account name, campaign pillar color dot, time, engine icon, and state badge.
2. **Recurring Posting Slots**: Define preferred weekly cadence slots per account (e.g., Xiaohongshu Tue/Thu/Sat 19:30; Weixin Wed 08:30). From a Campaign, clicking **Auto-slot** fills the next open slots for each selected account while still requiring explicit approval before scheduling.
3. **Drag-and-Drop Rescheduling with Re-Approval**: Moving a scheduled delivery chip opens a focused confirmation sheet showing the old vs. new local time (+ DST/nonexistent time validation) and explicitly re-approves the delivery; cancelling leaves the original schedule intact.
4. **Live-Verified Platform Capability Matrix**: Expose per-account operational readiness across 6 distinct columns (*Profile Sync*, *Post Sync*, *Draft Stage*, *Publish*, *Thread Reply*, *Trends*) with native metadata support where verified (topics/#tags, cover selection, original-content toggle, visibility). Untested or restricted operations stay explicitly marked `Manual only` or `Unavailable` with policy reason.

---

### 4.6 Closed-Loop Analytics, Competitor Watchlists & Review Reports (`analytics`)

**Job to be done**: Know which content pillars, formats, and posting times actually grow each account—and learn systematically from public benchmark accounts—strictly from locally committed DSphere observations.

**Key capabilities**:
1. **Campaign & Content-Pillar Attribution**: Aggregate SQLite post samples by Campaign, Content Pillar, Format (Video / Carousel / Article), and Publish Window. Strictly separate incompatible metrics (Article Reads ≠ Video Views ≠ Impressions) and show sample coverage (`14/16 posts sampled · last sync 28m ago`).
2. **Golden-Window Post Velocity**: Opt-in post-publish sampling schedule attached automatically to a newly verified publication (`+2h`, `+24h`, `+72h`, `+7d`), visualized as a velocity curve comparing a post's trajectory against that account's own median from SQLite history (never invented baselines).
3. **Account Growth Continuity**: Integrates the existing 4-chart daily Account Growth panel (Followers, Following, Likes Received, Posts over 7/30/90/365d) alongside per-post attribution.
4. **Competitor & Benchmark Watchlists (对标账号监控)**:
   - Register public benchmark accounts/posts on permitted platforms (read-only DSphere Browser collection, strictly separated from owned accounts and labeled `Benchmark · External`).
   - Capture public post titles, formats, visible counts, and top visible comments into dedicated SQLite tables with collection timestamps and coverage flags.
   - **Agent Breakdown**: Ask a chosen engine to analyze selected SQLite benchmark records (hook structure, title length, visual format, comment audience pain points) and click **Create campaign brief** with immutable source citations.
5. **One-Click Operation Review Report (周报 / 月报)**:
   - Generates a structured Markdown / HTML / printable PDF report for any selected date range (7d / 30d / custom) strictly from committed SQLite rows.
   - Sections: Executive KPI table (with missing-vs-zero notes and data freshness), Top 3 & Bottom 3 posts, Content Pillar mix vs. target, Audience Sentiment & Top Questions from comments, and Agent-proposed next-period actions.

---

### 4.7 Community Triage, FAQ Grounding & Audience Flywheel (`inbox`)

**Job to be done**: Turn a raw chronological comment stream into prioritized customer conversion, reputation protection, and next-week content ideas.

**Key capabilities**:
1. **Local AI Intent & Risk Triage**: When new comments commit to SQLite (or on manual click **Triage unread**), run the selected local agent/LLM offline over saved SQLite text (zero browser calls) to assign:
   - **Lead / Purchase Intent** (`询单/求链接`) — high priority
   - **Negative / Risk Alert** (`负面/客诉`) — critical priority, surfaces on Today → Needs You
   - **Product / How-To Question** (`产品咨询`) — medium priority, matched against Brand Playbook FAQs
   - **Praise / Community** (`正向互动`) — standard
   - **Low-signal / Spam** (`低质/广告`) — collapsible
   - Every triage label displays the classifying engine logo, confidence badge, and supports 1-click manual override.
2. **FAQ-Grounded Suggested Replies**: Extends FS-001 Posts 2.2–2.3 reply drawer so generation can attach matching **Brand Playbook FAQ snippets** and tone rules alongside the saved post text and original comment—displaying exact outbound context before calling the engine, and enforcing individual confirmation + exact-thread DSphere verification before sending.
3. **Comment-to-Content Flywheel**: A dedicated **Audience Questions** tab clusters recurring questions from the last 14/30 days of SQLite comments (e.g., *"12 readers asked about waterproof rating & sizing"*), letting the operator launch a pre-filled Campaign brief in one click with linked comment citations.
4. **Lightweight Local Audience Notes**: Attach private workspace-local notes/tags (e.g., `VIP reader`, `Recurring buyer`, `Follow up`) to a commenter handle in SQLite—strictly local, never synced externally.

---

### 4.8 Approval-Gated Operator Playbooks (`playbooks`)

**Job to be done**: Eliminate repetitive daily clicking without violating FreeSocial's human-in-the-loop safety model.

**Design principle**: Playbooks compose existing typed runtime operations into a repeatable pipeline that **always stops cleanly before any external write**.

**Built-in Playbook templates**:
1. **Morning Operations Briefing** (*Daily, opt-in schedule or 1-click*):
   - Step 1: Verify DSphere Browser & active account sessions (read-only)
   - Step 2: Sync confirmed Account Center profiles (read-only)
   - Step 3: Sync up to 20 recent posts & visible comments for selected accounts (read-only)
   - Step 4: Run local AI intent/risk triage on new SQLite comments
   - Step 5: Pre-draft FAQ-grounded reply suggestions in memory for Lead & Question comments
   - **Gate**: Pause and post summary to **Today → Needs You** for human review & individual send approval.
2. **Trend-to-Campaign Pitch** (*Weekly or on-demand*):
   - Step 1: Collect permitted Trend watchlists via DSphere Browser into SQLite
   - Step 2: Score signals against Brand Playbook pillars & audience persona locally
   - Step 3: Propose 3 campaign briefs with angles and citations
   - **Gate**: Operator selects an angle to materialize into a Campaign draft.
3. **Post-Publish Golden-Window Check** (*Triggered automatically after verified publish, opt-in per account*):
   - Runs bounded read-only single-post refreshes at `+2h`, `+24h`, `+72h`, `+7d` via the per-instance FIFO queue, skipping gracefully if the computer was asleep or DSphere is offline.

**Hard guardrails**:
- Playbooks NEVER auto-publish posts, auto-send replies, switch engines silently, or bypass per-instance concurrency budgets.
- Every run records a step-by-step audit trail in SQLite with stop/cancel controls, live DSphere tab preview during browser stages, and partial-commit preservation on interruption.

---

## 5. High-Resolution UI Design System & Screen Contract

All FS-002 screens adopt FreeSocial's existing **`ework` neutral desktop design system** (`src/renderer/src/theme.css`) with high-density operational ergonomics:

- **Logical Canvas**: `1600 × 1000` (exported at `3840 × 2400` 2.4× Retina PNG for visual review); responsive down to `1280 × 800` with collapsible sidebar and contextual floating right drawers (`R28`, `560–680px`).
- **Typography**: System UI stack (`-apple-system`, `Segoe UI`, `PingFang SC`, `Microsoft YaHei`); `22px` page title (600), `14px` body, `13px` controls/tables, `11–12px` provenance badges and tabular-num KPI counters (`font-variant-numeric: tabular-nums`).
- **Color & Elevation**: Pure `#FFFFFF` canvas, `#F9FAFB` sidebar, `0.5px`/`1px` `rgba(0,0,0,0.08)` hairline borders, `#0F1115` ink-black primary CTAs, semantic status pills (Success `#E6FAED/#15803D`, Warn `#FEF5E7/#DD8629`, Error `#FEF2F2/#EC1313`, Info `#EDF3FE/#4176E6`). Full dark mode (`#151517` base / `#232324` cards).
- **Identity Rules**: Every account chip renders an `18px` platform logo beside its handle/name; every engine selector/receipt renders an `18px` agent or LLM logo beside its label; DSphere status renders the official DSphere Browser icon.

See [docs/FS-002/design/README.md](design/README.md) for all **10 high-resolution 3840 × 2400 design screens** (7 English Light core views + Dark Mode + 2 Simplified Chinese views) and [prototype.html](design/prototype.html) for the interactive clickable studio.

---

## 6. Data Model & SQLite Evolution (Additive Schema 6+)

All new storage tables extend local SQLite (`workspace.sqlite`) additively with workspace foreign keys, strict revision checks, and zero secrets:

| Table Group | Core Tables | Ownership & Invariants |
|---|---|---|
| **Brand Playbook** | `brand_playbooks`, `brand_pillars`, `brand_facts`, `brand_rules`, `brand_faqs` | Owned by `features/playbook/`. Revisioned per workspace; deterministic rule scanner reads `brand_rules`. |
| **Campaigns** | `campaigns`, `campaign_variants`, `campaign_preflight_runs` | Owned by `features/campaigns/`. Links `brief_revision` to per-account variants and existing `deliveries` rows. |
| **Asset Hub** | `workspace_assets`, `asset_derivatives`, `asset_usages` | Owned by `features/media/`. Immutable originals; deletion blocked while referenced by active campaigns/deliveries. |
| **Benchmarks & Attribution** | `benchmark_accounts`, `benchmark_samples`, `golden_window_schedules`, `generated_reports` | Owned by `features/analytics/`. Strictly isolated from owned account totals; every metric retains source, unit, observed_at, and coverage. |
| **Community Triage** | `comment_triages`, `audience_notes`, `question_clusters` | Owned by `features/social/`. Local annotations keyed by existing deduplicated comment IDs; never overwrites raw scraped comment text. |
| **Playbooks** | `playbooks`, `playbook_runs`, `playbook_step_logs` | Owned by `features/playbooks/`. Composes existing registered operations through central dispatcher; write operations forbidden in autonomous steps. |

---

## 7. Acceptance Test Matrix (FS-002-01 – FS-002-18)

| ID | Pillar | Given | When | Then |
|---|---|---|---|---|
| **FS-002-01** | Today | 1 paused auth-wall delivery, 1 high-risk comment, 2 due posts | Open Today offline and online | Needs You orders blocking & risk items first; clicking Resolve opens the exact drawer/row; offline shows stale badges with last sync age |
| **FS-002-02** | Playbook | Configured forbidden words ("最便宜") and FAQ ("30-day warranty") | Run pre-flight on a draft containing "最便宜" | Deterministic compliance check blocks approval and highlights the exact phrase before any model or browser call |
| **FS-002-03** | Campaigns | 1 source brief + 4 target accounts (Douyin, XHS, Weixin, X) | Generate native variants, edit XHS manually, update source | XHS manual edit survives with "Source updated" diff banner; X stays in separate Manual Export section; approval binds exact per-channel revisions |
| **FS-002-04** | Campaigns | Staggered matrix batch (+15m) with 3 accounts, 1 engine offline | Attempt batch approval | Offline engine row is blocked; operator can approve only ready rows; no silent engine fallback occurs |
| **FS-002-05** | Assets | 1 original hero photo used in 2 campaigns | Attempt to delete original; create XHS 3:4 carousel derivative | Deletion is blocked with usage list; derivative saves separately while original bytes remain unchanged |
| **FS-002-06** | Assets | Weixin article draft + inline images | Run Weixin Editorial Packager | Produces styled HTML + matching white-theme cover preserving exact copy and inline images; never triggers publish |
| **FS-002-07** | Assets | 9:16 vertical video imported for Douyin | Open Video Packaging Inspector | Shows accurate Douyin safe-zone overlay, extracts local cover frame, and flags oversized/non-MP4 files pre-upload |
| **FS-002-08** | Calendar | Scheduled post at Tue 19:30 | Drag to Thu 20:00 and cancel; then drag again and confirm | Cancel preserves original schedule & approval; confirm invalidates old approval, records new explicit approval and UTC+IANA instant |
| **FS-002-09** | Analytics | 10 Weixin posts (reads) + 10 Douyin posts (views), 2 with hidden counts | Open Campaign & Pillar Attribution | Reads and views remain in distinct columns; hidden counts show `—` (never `0`); offline reopen matches SQLite identically |
| **FS-002-10** | Analytics | Verified publish with Golden-Window enabled | Advance scheduler across `+2h` and `+24h` with 1 offline wake | Runs bounded read-only refreshes when online; skips gracefully when offline and flags gap without burst retry |
| **FS-002-11** | Benchmarks | 2 public competitor accounts scraped via DSphere Browser | Open Analytics → Benchmarks → Create Campaign Brief | Benchmark metrics never merge into owned Dashboard totals; generated brief preserves source URL, handle, platform logo, and capture timestamp |
| **FS-002-12** | Reports | 30 days of SQLite profile/post/comment history | Export Weekly Review Report (EN & zh-CN) | Generated report contains only committed SQLite figures, explicit missing-data disclosures, and zero secrets or browser handles |
| **FS-002-13** | Inbox Triage | 25 newly synced comments (leads, risk, FAQ, spam) | Run local Triage unread | Classifies offline via chosen engine with engine logo badge; zero browser calls; user override persists across restart |
| **FS-002-14** | FAQ Reply | Comment asking about warranty + saved Brand FAQ | Generate suggested reply → edit → send via DSphere | Pre-generation preview shows post text + matched FAQ snippet; editing resets send consent; send verifies exact thread via DSphere |
| **FS-002-15** | Flywheel | 8 comments asking similar shipping question | Open Audience Questions → Create Campaign | Clusters questions from SQLite and pre-fills a new Campaign brief linking original comment citations |
| **FS-002-16** | Playbooks | Morning Briefing playbook enabled | Run playbook when 1 account hits login wall | Completes healthy accounts, marks login-wall step `needs_user`, commits partial SQLite reads, and stops cleanly before any write |
| **FS-002-17** | Localization | Active Campaign + Triaged Inbox + Brand Playbook | Switch `English ↔ 简体中文` and restart | All UI chrome, badges, compliance messages, and charts switch immediately; user copy, platform content, and approvals remain unchanged |
| **FS-002-18** | Cross-OS | Windows 11 x64 + macOS Apple Silicon clean profiles | Execute smoke + controlled DSphere fixture + backup/restore | Both OS builds pass; restored workspace backup contains playbook/campaigns/history with all secrets and publishing approvals stripped |

---

## 8. Phased Delivery Roadmap

| Phase | Target Scope | Primary Value Unlocked | Exit Gate |
|---|---|---|---|
| **Phase 1 · Daily Loop** | Brand Playbook (`playbook`), Today Command Center (`today`), Comment Intent/Risk Triage + FAQ Grounding, live connector parity on Douyin / Xiaohongshu / Weixin / TikTok, Windows x64 verification | Turns FreeSocial into an indispensable daily workspace with immediate time savings and risk visibility | FS-002-01, 02, 13, 14, 17, 18 |
| **Phase 2 · Content Factory** | 1-to-N Campaign Matrix (`campaigns`), Workspace Asset Hub + Weixin/XHS/Video Native Packagers (`assets`), Visual Editorial Calendar + Posting Slots (`calendar`) | Cuts multi-platform creative prep and compliance checking by 3–5× | FS-002-03, 04, 05, 06, 07, 08 |
| **Phase 3 · Growth Intelligence** | Campaign/Pillar Attribution, Golden-Window Velocity, Competitor Watchlists, One-Click Review Reports (`analytics`), Comment-to-Content Flywheel, Approval-Gated Playbooks (`playbooks`), Workspace Backup/Handoff | Compounds local SQLite history into measurable growth decisions and repeatable semi-autonomous routines | FS-002-09, 10, 11, 12, 15, 16 |

---

## 9. Open Decisions for Project Owner Sign-Off

1. **First-Wave Persona Priority**: Should Phase 1 optimize first for **CN-primary creators** (Douyin + Xiaohongshu + Weixin Official Accounts) or **cross-border bilingual brands** (CN + TikTok/Facebook/YouTube)?
2. **Playbook Background Execution**: Should scheduled Playbooks require **System Tray Mode** to be active (matching existing scheduler rules), and what should the default per-run browser time cap be (proposed: 15 minutes)?
3. **Benchmark Watchlist Retention**: Proposed default retention is 90 days for benchmark aggregate metrics and 30 days for captured benchmark comments—confirm or adjust per brand privacy policy.
4. **AI Media Providers in Phase 2**: Confirm whether to ship local-only packaging (Weixin editorial + XHS carousel + FFmpeg safe-zone/cover) first and gate paid image/video generation behind an opt-in workspace spend cap.
