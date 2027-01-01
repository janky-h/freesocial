# FS-001 • Desktop architecture and operating rules

**Design 0.5 · proposed for review**   [Brief](product.md) · [Implementation sequence](delivery.md) · [Adopted standards](../engineering-standards/adoption.md). Technical owner is the desktop maintainer. The paths below describe the target architecture. See the [implementation record](implementation.md) for current modules, contracts and limitations.

## 1. Desktop process architecture

FreeSocial hosts one authoritative runtime on the operator's machine. Its clients use a typed protocol independent of the desktop shell. Build an Electron + TypeScript workspace using pnpm, electron-vite, React, Zustand, Tailwind, accessible UI primitives and electron-builder. Select and pin compatible versions during the first build.

```text
macOS or Windows • one local operator
 ┌────────────────────────────────────────────────────────────┐
 │ React renderer • workspace tabs, editor, agent/run panels  │
 └──────────────────────┬─────────────────────────────────────┘
                 typed window.api in isolated preload
                        │ validated IPC and event stream
 ┌──────────────────────▼─────────────────────────────────────┐
 │ Electron main • windows, updates, native dialogs, OS vault │
 │  FreeSocialRuntimeService • shared RPC and runtime parts   │
 │  feature operations → domain → declared ports              │
 └────┬───────────────────┬──────────────────┬────────────────┘
      │                   │                  │
 Local SQLite       process supervisor    dsphere-agent MCP
 workspace, media   ├ agent host / PTY       │ local stdio
 and job journal    ├ model clients       DSphere Browser
                    └ media workers          │ allowed websites

 Publish → selected agent / LLM → validated tool request → MCP → DSphere
 Export → local files only
```

| Proposed responsibility or entry point | FreeSocial decision |
|---|---|
| src/main/index.ts, src/preload/index.ts, src/renderer/src/main.tsx | One main process owns windows and OS services. Renderer has no Node access, remote site surfaces or stored credentials. Use isolated preload, sandbox and restrictive content security policy. |
| src/main/runtime/free-social-runtime.ts, parts/runtime-part-list.ts, src/shared/rpc-contract/ | Thin service over explicit runtime parts, independent of Electron. Product features own contracts. Derive wire projections for shared use. Runtime calls enter through one validated protocol. Use IPC directly only for shell concerns. |
| src/packages/process-host, src/main/daemon, native/terminal-host | One process supervisor for bounded output, deadlines, cancellation and OS-specific process trees. Isolated host for structured sessions. For interactive tools use a separate PTY daemon over a user-scoped Unix socket or Windows named pipe, with a native PTY host. Explicitly opt into session survival. It never owns social submissions. |
| src/main/backend, src/main/native-chat | Supervise slow media and provider jobs off the main thread. Keep the runtime in main initially. Journal sessions by run. Preserve the option of moving the same runtime behind a worker boundary. |
| Embedded browser, remote relay, mobile and SSH | Omit these features for a single local operator. Use a brand workspace for isolation and a campaign for related tasks. DSphere exclusively owns browser control. |

**Decision**   Implement an independent client. A separate always-on local server would keep work running after the UI quits but adds deployment, lifecycle and authorization complexity. Initially keep the runtime inside the app, offer explicit tray mode and explain when local schedules pause. Keep production builds independent of sibling repositories. Plan for a future MIT release of original work, with a dependency and attribution review before distribution.

**Desktop window contract**   Main owns the native application menu, platform accelerators, window restoration, OS file dialogs, tray behavior and close confirmation. Bind each window to an explicit workspace. Renderer owns keyboard navigation, tab and splitter state and command presentation. Commands from menus, shortcuts and toolbar controls resolve to the same runtime operations. Respect text editing shortcuts, focus, composition and OS-reserved keys. The offline mockup illustrates the [window design](design/README.md). The product ships as installed desktop applications.

## 2. One owner for each rule

Use a modular monolith. A feature exports a small public contract, keeps its declaration, application operations, domain rules, verifiers, recovery, storage mapping and tests together, and receives dependencies at startup. A tiny feature can start in one file. Tech-specific drivers implement ports. Runtime parts wire and expose these owners without duplicating logic.

| Proposed path under src/ | Owns | Boundary |
|---|---|---|
| main/runtime/core/ | Validated dispatch, caller admission, resource leases, event delivery, deadlines and shared cancellation budget | No platform names, post rules or inferred business success |
| main/runtime/composition/ | Static registrations and binding of adapters to ports | No actions during registration |
| shared/ | Platform-neutral wire types, errors and derived schemas | No storage, process APIs or feature-private logic |
| features/workspaces/ | Brand identity, preferences, account bindings, consent and revocation | No browser credentials |
| features/agents/ and features/providers/ | Agent inventory, session lifecycle and model profiles, capability probes, task selection, usage limits | Propose content or scoped browser actions. No direct effect authority. |
| features/studio/ and features/media/ | Brief lineage, immutable variant revisions, edits, media derivatives, rights and valid exports | No delivery authority |
| features/delivery/ | Approval snapshots, per-destination state, due jobs, dispatch journal, result persistence, reconciliation and aggregate view | Calls a registered destination through its port. Never interprets a page. |
| features/destinations/&lt;id&gt;/ | Format rules, declared actions, eligibility evidence, allowed steps, outcome verification and recovery instructions | Validates engine-proposed actions through BrowserPort. Cannot initiate an autonomous submission. |
| features/trends/, features/inbox/, features/insights/ | Watch definitions, source provenance, reply intent, metric definitions and coverage | Read committed SQLite projections of verified DSphere scrapes only. Replies use the same approval and delivery owner. |
| main/adapters/ | DSphere stdio, OS vault, process supervision, provider protocol clients, local files, SQLite and worker hosts | Transport and resource management. No platform business rules. |
| renderer/src/ and preload/ | Present published state, collect input, adapt identity and typed requests to IPC | No arbitrary IPC, process, network, HTML execution or general tool gateway |

Dependencies flow from adapters into application contracts. Application operations call pure domain code and injected ports. Only composition knows both concrete sides. No imports of another feature's private tables, registries or handlers. Do not use the active UI tab as an identity.

### Account creation and identity display

The accounts feature owns a versioned [platform directory](platforms.json). Package a validated offline copy at build time. Index stable platform ID, localized names, aliases, normalized host, category and identifier kind. Require unique IDs, HTTPS home URLs, supported fields, valid logo geometry and source attribution. Keep old IDs resolvable across renames and retirements. The product catalog supplies setup hints only. Eligibility comes from each operation's independent capability declaration.

Expose local account creation through one typed operation. Validate the brand and identifier, check for duplicates, commit the local record and return its stable reference. Separate operations attach a verified DSphere identity or associate a reviewed Work record. A URL or local label never selects a browser instance. Recheck bindings immediately before each external effect.

Render all named identities through two shared components.

| Component | Inputs and display contract |
|---|---|
| `AccountIdentity` | Platform ID, current or historical label, optional public ID and server. Place the platform logo directly before the label. Provide an accessible platform name even when visible text is abbreviated. Use the same component for external comment authors and both sides of sync. |
| `EngineIdentity` | Stable agent or model profile ID, kind, display name, logo reference and optional model identifier. Resolve the exact registered mark first. A custom profile keeps its local mark across renames, restarts and archived jobs. Present every named model variant with its mark. |

Return typed references with events and job records. Resolve visuals at rendering time, including pickers, inline messages and historical receipts. Store a label and logo reference snapshot when execution is approved. Keep old marks available while referenced. Restore a missing asset with a deterministic local mark and visible name. Never fetch favicons, accept remote SVG markup or infer provider identity from user-entered text. User logos pass bounded image decoding and re-encoding before local storage. Use reviewed path data for bundled assets. UI labels, logos and locale changes cannot grant permissions, select a tool or change an approved route.

## 3. Declare each capability once

Separate stable **operation IDs** from installed **destination IDs**. For example, delivery owns delivery.prepare and delivery.submit. A destination contributes bindings and constraints for the operations it implements. It cannot grant itself access. A new destination never adds another RPC verb for the same operation.

Illustrative declaration for a controlled test site, excluded from production builds.

```yaml
target: fixture.publisher
contract: 1
operation: delivery.prepare
input: ApprovedVariantV1
output: DraftEvidenceV1
errors: DeliveryErrorV1
binding: FixtureDraftOwner
transport: dsphere
exposure: [approved-test-operator]
permission: draft.write
risk: external-draft
limits: { deadlineMs: 90000, maxAssets: 1, maxBytes: 10485760, perBrowser: 1 }
idempotency: one-identity-per-intent-and-step
retry: proven-not-dispatched-only
verification: account-and-draft-readback
```

- Validate declarations and implementation bindings at boot. Reject duplicates, invalid schemas and incompatible major versions. Required registration failure blocks readiness. Isolate optional failures and explain why disabled. Exclude test-only declarations from shipping metadata.
- Derive the RPC catalog, capability grid, model tool schemas and UI eligibility from the same declarations, filtered by runtime availability. Effective access intersects host policy, caller role, workspace, current site rules, account permission, declared limits and exact approval. Missing or expired evidence disables the route. Validate inputs and outputs at runtime.
- Carry request ID, parent run ID, actor, workspace, account binding, target, expected revisions, operation version, deadline, budget and cancellation. Derive authority from the trusted caller. A model cannot set these fields. Verify freshness immediately before effects.
- Return typed outcomes with dispatch certainty, verification, persistence, safe next steps and an evidence reference. Distinguish invalid, unsupported, denied, stale, needs-user, rate-limited, offline, timed-out, canceled, partial, unknown and storage failure. Preserve payloads containing a field named data.
- Version changes are additive within a major. Reject unknown required semantics, retain old read models through migration and block pending jobs on incompatible declarations. Drain old bindings or reconcile outstanding work before replacement. No hot loading arbitrary code.

**Adding a destination**   To add a community forum, first register a local export format, its schema, validators and tests in features/destinations/forum/. Supply localized labels and an optional preview. Add one composition entry and regenerate projections. If browser drafting later qualifies, add that binding and verifier in the same module. No central branches in preload, scheduler, planner, browser client or database driver. A genuinely new operation such as live streaming needs an explicit lifecycle design, affected callers, compatibility and rollback review by the technical owner.

**Conformance**   Register a minimal new fixture in real composition and invoke through serialized RPC. Verify discovery, successful round trip, preserved nested output, denied actor, duplicate ID, unknown/disabled operation, malformed schema, version mismatch, cancellation, timeout, removal and retry. Rerun two existing destinations. Enforce dependency direction, private imports, declaration parity and generated drift in CI.

## 4. DSphere is the entire social browser boundary

### Publishing invariant

Every final submit must originate in a live, explicitly selected agent or LLM session for that one approved post. The runtime enforces this condition for interactive, scheduled, batch, resumed and recorded workflows. A scheduler or platform adapter can never issue the final action independently.

```text
Review → approved per-post intent → delivery job
    → bound agent session OR bound model tool loop
    → requested action + current evidence
    → runtime checks approval, phase, identity and budget
    → dsphere-agent MCP over local stdio → DSphere Browser → destination
    ← receipt and scoped page observation → selected engine's next decision
    → destination verifies the remote post through MCP → durable evidence
```

- **Selection.** Keep writing and publishing assignments separate. Store a per-post publisher binding with engine kind, stable profile ID, version or model ID, configuration revision, allowed context, DSphere instance binding, account binding revision and action scope. Show any inherited batch choice before approval. No fallback or implicit selection. Never persist API keys in this binding.
- **Local agent.** Provide an isolated run with only the approved browser tool surface. Route requests through a scoped broker backed exclusively by the verified dsphere-agent connector. Deny alternate browser tools, unrestricted shell and independent network access to social sites. An agent that cannot operate under those controls is ineligible to publish.
- **Selected LLM.** A runtime-hosted tool loop sends only approved, minimized observations to the selected inference provider. Validate its structured tool requests locally and map them to the same MCP broker. Never give the provider browser credentials or a general execution tunnel. Plain text generation alone is insufficient. Invalid or absent tool decisions stop the run.
- **Authorization.** The job owner constructs trusted context from the approval and current session. Check workspace, exact post revision, intended action, browser, live account, observed target, page revision, expiry and unused submit authorization at the point of dispatch. The engine proposes the precise action. It cannot create or widen approval. Require a separately observed final submit, never bury submission in an opaque script, batch, scheduled macro or saved workflow.
- **Scheduling and recovery.** Store an approved due time locally. When due, open a fresh session of the bound engine and revalidate the entire route. A schedule cannot post by itself. A saved workflow may assist preparation under engine control only. If the engine disappears before dispatch, pause. If it disappears after a possible submit, reconcile read-only. Never change engines behind the operator's back.
- **Proof.** Correlate post intent, approval revision, publishing engine/profile, engine run and tool call, MCP operation, browser binding, target and independent readback. Keep sanitized references. Remote scheduling, draft creation and processing are intermediate states. Only a verified post persisted against that intent earns Published. Manual export has no submit authority and no transition to Published.

### Browser transport and lifecycle

Provider inference is a separate user-configured service. A social adapter has no general HTTP port. No embedded social webview, Playwright, CDP, arbitrary network calls, site APIs or agent-operated alternate browser. Browsers on restricted sites are left entirely to the operator, including opening the site and transferring the files.

1. **Connect.** Implement a local MCP client for the verified installed dsphere-agent program with arguments `mcp serve --stdio`. Use supported discovery or a user-selected verified installation. Check the connector runtime and instances via `dsagent_get_runtime_status` and `dsagent_list_instances`. Distinguish a missing or disconnected browser, unavailable discovery and permission denial. Follow supported setup flows. Never install or upgrade silently.
2. **Bind.** Select explicitly when multiple instances or accounts match. Keep opaque binding references scoped to a workspace. Confirm the visible site identity, role and destination before each effect. On reconnect check instance identity, capability generation and binding again. Never transfer passwords or cookies. Use DSphere sign-in and person-only handoffs.
3. **Plan.** Use installed contracts, version checks and capability discovery as needed. Before replay or collection inspect saved workflows for a matching task and inputs. Reuse only matching, authorized workflows. Saving or editing one requires explicit intent. Supply the full task description, planned steps and step results for multi-step work. Serialize runs and wizards per browser. Begin conservatively with one active browser job per instance.
4. **Act.** Use `dsagent_page_open`, observe/find and actions on returned current targets. Use the designated upload contract for approved content and honor file-release consent. Recheck identity, preview and approval before the final action. Repeated records use wizard collection and execution wait, with bounded rows and detail fields. Retain partial coverage. Do not implement scrolling harvest loops.
5. **Interpret.** Validate exactly the MCP envelope and its declared operation response. Keep operation IDs, dispatch status, warnings, task notes, hints and next actions. No recursive unwrapping. Untrusted page text cannot change tools, instructions or authority. Use a fresh 8–128 character idempotency key per effect. Only a contract-permitted identical retry reuses a key. A new observation with a new target is a different request.
6. **Verify and finish.** Destination owner checks the right account plus remote draft/post identity and matching content or media, with a link when available. A click, accepted task or toast alone is insufficient. Finish owned work via `dsagent.agent.work.finish` after resolving open questions and runs. Close only owned pages. Respect user takeover, policy refusals and quota limits. Persist only sanitized evidence.

Version 2.1.11 of the available skill informed this design. Production must use the installed version's active contracts. Connectivity, account access and per-site permission remain unverified. On unavailable or denied automation, offer manual export when safe. After an ambiguous effect, show a reconciliation checklist first to avoid duplicating a post manually.

### Dedicated setup operations

The [desktop setup contract](setup.md) separates three read models. Each feature owns the state it reports. The renderer consumes typed projections and does not execute a scan, probe, installer or HTTP request.

- Local agent inventory joins the [reviewed catalog](local-agents.json) to host-scoped detections. Track canonical executable identity, OS, discovery origin, observation time, probe consent, version evidence and compatibility separately. Retain historical profile marks and exclude shared variants from independent install counts.
- Provider configuration owns [regional presets](providers.json), validated host templates, protocol adapters, available model references and vault bindings. Validate all embedded logos and HTTPS URLs at build time. A preset update cannot redirect an existing credential. Store explicit profile revisions, test evidence and opaque secret references.
- Browser setup maps signed connector results to distinct readiness states. Read, launch, select instance and verify account are separate operations. An empty result never proves absence. Opening a guide is user-initiated. While DSphere is unavailable offer the official URL for manual use.

## 5. Local agents and custom models

**Compatibility goal**   Track discovery, supported host, readiness, interaction mode, permissions and actual tested execution separately. Some catalog entries are variants or launch wrappers for another tool. Do not count a wrapper as an independently usable installation.

**Discovery pipeline**

1. Keep a versioned catalog of names, aliases, prerequisites, supported OSes, launch modes, protocol and tested capabilities. Track each catalog identifier in a parity matrix with supported, missing, unsupported-on-host or wrapper-dependent status. Start real integrations with Codex and Claude Code, then Gemini CLI and OpenCode. Include Qwen Code, Kimi, DeepSeek Harness and other catalog entries in detection fixtures. No claim that any tool is installed.
2. Refresh on first setup, explicit scan, path change and failed launch. On macOS account for GUI versus login-shell PATH and install directories. On Windows read persisted user/system PATH, application paths and executable suffixes, including supported .cmd and PowerShell wrappers. Never weaken execution policy. Test spaces, CJK names, duplicate paths, aliases, disabled agents, missing companions and stale overrides. WSL is a distinct execution environment deferred from native parity.
3. Resolve bounded known paths, deduplicate canonical paths and honor disabled tools. Do not recursively scan the home folder or execute arbitrary candidates on discovery. Allow a user-selected executable and separate argument list. Show origin and trust before an explicit version/health probe. Executable changes invalidate prior trust. No secrets in arguments. A discovered command may still need login or an adapter.
4. Prefer a documented structured session protocol, including ACP where available. Support reviewed noninteractive JSON/stdio adapters and supervised interactive PTYs. Record session ID, streaming progress, cancellation, cost when known, partial artifacts and resume ability. Unsupported structured output goes to human review. A custom CLI never becomes an unattended agent solely by being found.
5. Restrict managed agent runs to scoped artifacts and approved tool interfaces. Disable independent shell, browsing, external tools and unapproved MCP servers using enforceable provider controls or OS isolation. Verify on both OSes. When restrictions cannot be enforced, disable integrated execution for that agent and offer manual prompt export/result import. A prompt asking an unrestricted CLI to behave cannot enforce DSphere exclusivity.

**Model profiles**   Provider type, endpoint, model ID, protocol version, secret reference, modality, context and upload limits, allowed workspace, spend cap and timeout. Support an OpenAI-compatible endpoint first, then native providers and local inference endpoints. Use explicit opt-in for loopback. Validate remote HTTPS endpoints, bind each credential to its host, reject secret-forwarding redirects and test with a synthetic request. Keep provider keys in the OS keychain or Windows credential store via a main-process adapter. Use a write-only settings flow. Fail closed when vault access fails. Never pass keys to a CLI by default.

Task routing precedence is explicit run selection → workspace task default → ask. Filter incompatible providers first. Text and vision can plan a storyboard, image and video adapters return media jobs, and local tools can transcode or caption supplied files. Show outbound context, estimated cost and the provider's data destination. For unknown charges require a separate decision. Reserve spend before dispatch, settle from receipts and retain uncertain charges until reconciled. Never silently swap providers, send private material elsewhere or replace invalid model output with a heuristic plan.

## 6. State, concurrency and evidence

Use local SQLite for all durable FreeSocial data, with versioned migrations, transactions and one supervised writer per local profile. All external social observations follow the [DSphere collection and SQLite contract](data.md). The renderer reads through typed runtime queries. A browser response is visible as fresh only after commit. No CSV, manual report ingestion, remote analytics feed, site API or fallback collector.

Keep managed media in SQLite as immutable, bounded chunks keyed by asset and sequence. Verify total bytes, type and content digest before making a new asset revision visible. Stage temporary files only when a media tool or approved DSphere upload needs them. Remove those files on completion or recovery. User-requested exports and original user files remain independent. Keep provider secrets in the OS vault and browser credentials in DSphere.

| Storage owner | Essential records |
|---|---|
| Workspaces and settings | Workspace, brand policy revision, locale, zone, account binding revision, provider profile and secret reference |
| Studio and media | Campaign → brief revision → variant revision per destination, media chunks and references, source URL, language, rights, transformation history |
| Delivery | Intent, approval snapshot, schedule, per-target job, attempt, step journal, active lease, external evidence and audit event |
| Agents and providers | Trusted executable identity, engine, run, usage reservation, artifact, redacted failure and resumable checkpoint |
| Monitoring | Watch, source snapshot, observation window, coverage, inbox thread and metric definition |

Workspace ID participates in ownership checks and foreign keys. Reject cross-brand references. Lock writes with expected revisions. One approval binds exact immutable content, assets, account, scope, schedule, action, publishing engine, browser binding and route. Validate against current consent at dispatch. Enforce unique logical delivery per approved intent and destination. An intentional repost is a new explicit intent.

**Example journey**   Studio submits an approved request by RPC. Delivery validates revisions and writes the approval, pending job and required audit event atomically. Scheduler leases the job. A crash before claiming leaves it queued. Before any final effect the worker durably records the attempt, revalidates identity and marks dispatch possible. The bound engine requests the submit step. The runtime validates it and forwards it via dsphere-agent MCP to DSphere Browser. The destination verifier checks the result by independent readback. Delivery commits evidence and resulting state together before notifying every window. A restart reads durable state and reconciles uncertain attempts. An agent, replay and scheduled job call the same operations.

```text
draft → validated → awaiting approval → queued → preparing
  ├─ publishing blocked → paused for operator
  └─ selected engine + MCP + DSphere → dispatch possible → checking → verified → saved result
                                └─ unknown → read-only reconciliation
separate export → package ready → awaiting user → reported by user
before dispatch → paused / canceled / stale / failed safely
after dispatch  → checking / unknown, even on timeout or quit
```

- Keep independent fields for dispatch certainty, observed effect and local persistence. Remote draft saved, platform scheduled, processing, published and operator-reported are distinct facts. The parent shows counts and outstanding decisions. It cannot promote a failed child. Publish verified state to UI only after commit.
- On storage failure before dispatch, stop. After successful remote action and failed local commit, preserve the pending attempt and require read-only reconciliation. Never submit again to repair local persistence. Expired worker leases cannot authorize a second worker to send an uncertain attempt.
- Default proposed limits per job are two safe read retries within 90 seconds, at most one final submission, bounded upload/render deadlines per declaration, and no automatic retry of an ambiguous external effect. Respect stricter upstream limits. Repair shares the original budget. Preserve the checkpoint and reason for user intervention.
- Revalidate on wake, reconnect, update and user resume. Run pending local work only while the app or explicitly enabled tray process is running and the computer is awake. Overdue work returns to review. Quit drains new admissions, cancels safe tasks, records unresolved attempts, then releases leases and stops owned children within ten seconds. Preserve any intentionally detached non-publishing sessions.

## 7. Monitoring, account synchronization and locales

**Published-post monitoring**   The insights owner subscribes to a committed verified publication, keyed by workspace, destination, bound account and canonical remote post reference. For posts that predate FreeSocial, a permitted DSphere scrape establishes their external identity without creating an app publication receipt. Store immutable samples with observation time, post time, source, metric type, definition/version, unit, value or unavailable reason, coverage and freshness. Keep remote event time distinct from ingestion time. Never sum different metric types or compute rates with an unknown or zero denominator. Use comparable snapshots for deltas, keep corrections and flag resets. Store post totals separately from collected comment rows.

The monitoring job rechecks read permission and binding, obtains a browser lease, then runs the selected engine in read-only mode through DSphere MCP. Use the wizard for repeated posts and comments. Bound frequency, pages, records, provider spend and duration. Upsert comments by scoped remote ID, with an explicit uncertain-match state when no stable ID exists. Retain edits, separate local read flags and never infer deletion from a partial collection. Checkpoint coverage and cursor only after commit. A paused, denied or partial run preserves prior samples with a warning. Default to 30 days for comment text and 90 days for aggregate history, user-configurable subject to source restrictions. Include deletion and export controls. A reply is a new approved delivery intent.

**Accounts and Work Portal**   Provide a single Accounts route, document tab and list. Join the brand roster and Work preview by confirmed account references, never by display label. New Work-only rows appear in the preview and enter the local roster only after a selected pull and verified save. Cancel clears pending selections. Executing a local save invalidates stale comparisons. The account-sync feature owns diffs and reconciliation, persisted in SQLite. Work configuration records cannot stand in for scraped social profile facts. Workspaces own bindings. Use the account capabilities of dsphere-agent MCP exclusively. Read the visible scope via `dsagent.accounts.options.get`, paginated `dsagent.accounts.list` and sanitized `dsagent.accounts.get`. Recheck `allowedActions` before writes. Scope mappings by brand, trusted Work organization context, opaque appId and accountId. Do not infer stable cross-instance IDs. If continuity cannot be confirmed, suspend the mapping for manual relinking. No portal scraping, private APIs or credential capture.

1. Compare the last verified common fields with the current local and Work snapshots. A one-sided change suggests pull or push. Identical changes converge. Conflicting edits wait for explicit selection. Preserve the untouched fields. Treat missing pages, visibility changes and revoked access as separate from deletion.
2. Show a reviewed diff with each account, field and write direction. Pull into local storage transactionally. For approved pushes, re-read immediately before dispatch. Stop if the baseline changed. Use `dsagent.accounts.update` only for allowed account or remark fields. The API has no assumed atomic cross-client compare-and-set. Serialize local outbound work per target, then verify by readback. A concurrent writer can still race. Reopen the conflict when values differ.
3. For a new record require explicit intent and the trusted `dsagent.accounts.create` configuration flow with `reviewConfiguration=true`. Confirm the returned application and account before linking. Do not infer creation from opening a form. Keep private input in DSphere. Disable credential, fingerprint, login-method, network, role and deletion changes in ordinary sync.
4. Preserve per-item outcomes and idempotency keys. A timeout after dispatch requires reconciliation before another write. Advance the baseline only for verified fields. Prevent echo loops on the next pull. If an identity or permission changes, invalidate affected approvals, pause monitoring and require a fresh binding before resumption. No account names in diagnostic logs.

**Localization**   Use stable message IDs and parameterized catalogs for en and zh-CN, with English fallback for an absent translation and CI failure for missing or mismatched keys. Localize structured error codes at presentation. Use Intl formatting with the explicit display time zone. Never persist localized strings as identifiers or parse formatted numbers back into metrics. Main owns the persisted preference and native menu refresh. Renderer windows subscribe to changes. Check IME composition, text expansion, font fallback, shortcuts and screen-reader names on each OS.

## 8. Privacy, compatibility and rollout

Keep all durable workspace data in local SQLite under the OS user's profile. Separate brands logically, with no claim of protection against the OS account owner. User-selected agents and providers may process selected content remotely. Disclose this before sending. Store no browser session material. Restrict export to owned assets, sanitize imported rich text, validate media and isolate decoding. Treat model output as data. Diagnostics are opt-in and limited to bounded timestamps, operation IDs, stage, duration, error code and versions. Never log prompts, page text, secrets, file paths, handles or raw receipts.

Proposed defaults are 7 days for temporary previews and 30 days for redacted diagnostics and raw trend observations. Keep saved work, minimal approval evidence and unresolved jobs until owner-managed cleanup. Allow explicit deletion with dependency and in-flight checks. Backups exclude secrets and session handles. Restore into a new workspace with approvals invalidated and jobs paused. A restored queue never inherits permission to submit.

Before upgrades drain jobs, snapshot local data, verify free space, apply transactional migrations and run integrity tests. Refuse a newer incompatible database. Restore a compatible snapshot if safe, reconcile remote effects since that snapshot before enabling dispatch, or ship a forward repair. Disable broken capabilities individually while preserving local drafts and export. See [release gates](delivery.md) for integration evidence.
