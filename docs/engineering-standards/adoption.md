# FreeSocial engineering standards • adoption 1

**Status**   Adopted for design and implementation. The initial workspace had no Git baseline. The first desktop build uses [package.json](../../package.json), a [frozen lockfile](../../pnpm-lock.yaml) and a [two-platform workflow](../../.github/workflows/desktop.yml). Documentation language is English with bilingual READMEs. The existing Weixin formatting instruction is preserved in [AGENTS.md](../../AGENTS.md).

**Source**   [janky-h/vibe-coding-standards v0.4.0](https://github.com/janky-h/vibe-coding-standards/tree/21aa3d8741d645c398fb83c4a4abfb11ef6c7c5f), commit `21aa3d8741d645c398fb83c4a4abfb11ef6c7c5f`, verified against origin HEAD. Read committed files via Git, excluding a local uncommitted edit in the reference checkout. Review upstream changes explicitly before updating this pin. No source was vendored.

| Adopted material at that revision | Local application |
|---|---|
| [New project setup](https://github.com/janky-h/vibe-coding-standards/blob/21aa3d8741d645c398fb83c4a4abfb11ef6c7c5f/docs/project-setup.md) and [guide template](https://github.com/janky-h/vibe-coding-standards/blob/21aa3d8741d645c398fb83c4a4abfb11ef6c7c5f/templates/AGENTS.template.md) | Root instructions, this decision record and [documentation index](../../README.md) |
| [A01–A12 and model-planned products](https://github.com/janky-h/vibe-coding-standards/blob/21aa3d8741d645c398fb83c4a4abfb11ef6c7c5f/docs/standard.md) and [S01–S08](https://github.com/janky-h/vibe-coding-standards/blob/21aa3d8741d645c398fb83c4a4abfb11ef6c7c5f/docs/extensible-architecture.md) | [Runtime boundaries, module declarations and conformance](../FS-001/architecture.md). Models propose work, action owners verify it. Static registration only. |
| [Workflow](https://github.com/janky-h/vibe-coding-standards/blob/21aa3d8741d645c398fb83c4a4abfb11ef6c7c5f/docs/development-workflow.md), [collaboration](https://github.com/janky-h/vibe-coding-standards/blob/21aa3d8741d645c398fb83c4a4abfb11ef6c7c5f/docs/collaboration.md) and [quality gates](https://github.com/janky-h/vibe-coding-standards/blob/21aa3d8741d645c398fb83c4a4abfb11ef6c7c5f/docs/quality-gates.md) | [Milestones and acceptance](../FS-001/delivery.md), per-task records, independent regression files, integrated checks and explicit exceptions |
| [Web testing](https://github.com/janky-h/vibe-coding-standards/blob/21aa3d8741d645c398fb83c4a4abfb11ef6c7c5f/docs/web-testing.md) and [installation](https://github.com/janky-h/vibe-coding-standards/blob/21aa3d8741d645c398fb83c4a4abfb11ef6c7c5f/docs/dsphere-agent-installation.md) | Required for browser-dependent behavior. Native desktop checks separately exercise real packaged apps on each OS. |

## Owners and command status

The product owner maintains the authoritative [brief](../FS-001/product.md). The desktop maintainer owns [architecture](../FS-001/architecture.md), src/main, src/preload, src/shared and composition. Feature owners own src/features/&lt;feature&gt; with corresponding tests in tests/. The design owner maintains the mockup and src/renderer. The integrator owns derived metadata, combined verification and docs/FS-001/verification.md. Design roles can be held by the same person. Assign names before concurrent implementation and declare when no independent review occurred.

| Purpose | Directory | Command or status |
|---|---|---|
| Inspect owned code | Project root | `find src tests scripts -type f` |
| Read current instructions | Project root | `cat AGENTS.md` |
| Install | Project root | `pnpm install --frozen-lockfile` with Node 22.23.5 and pnpm 12.21.0 |
| Format check and type check | Project root | `pnpm lint` and `pnpm typecheck` |
| Build and test | Project root | `pnpm test` builds first. Run `pnpm exec tsx --test tests/storage.test.ts` for a focused check. |
| Build and load locally | Project root | `pnpm build` then `pnpm start` for interactive use or `pnpm smoke` for two temporary-profile launches |
| Package and check | Project root | `pnpm run pack` for host OS, then `pnpm smoke:packaged`. See [evidence, exact targets and limits](../FS-001/implementation.md) for executed commands. |
| Controlled DSphere integration | Project root | `pnpm run smoke:social` after the [local model and test setup](../FS-001/social-implementation.md). This command uses a temporary publisher. Never point the fixture at a public site. |
| Distribution | Project root | Pending authorization and release gates. CI builds locally on each runner and publishes nothing. |
| Checks actually performed for design | Project root unless recorded otherwise | [Verification](../FS-001/verification.md) |

## Gate decisions

Record PASS with evidence, FAIL with first divergence, BLOCKED with missing evidence, NOT APPLICABLE with reason, or EXCEPTION with explicit approval. Never grant an exception to oneself. Only the project owner can accept an exception, recorded with gate, impact, alternative evidence, narrower scope, named approver, owner, deadline and closure condition. An exception cannot create authority or change an unknown result.

| Gate | Owner | Required evidence before advancing |
|---|---|---|
| G0 scope | Task owner | Baseline, classification, affected instructions, write boundaries, permissions and existing work |
| G1 product | Product owner | Brief before features, use cases, UI states, acceptance and resolved material decisions |
| G2 design | Technical owner | End-to-end flow, invariants, ports, contracts, compatibility, change footprint, failure plan and tests. Defects need a causal chain. |
| G3 implementation | Implementer and reviewer | Actual diff vs plan, builds, focused and boundary tests, contract parity and extension proof. Each defect gets its own new regression file. |
| G4 runtime | Verification owner | Loaded artifact identity, same-run outputs, durable readback, cancellation and recovery. Applicable DSphere journeys on final build. |
| G5 integration | One integrator | Review combined diff, derive metadata again, rerun affected checks and address conflicts on combined revision |
| G6 release | Release owner | Explicit authority, exact artifacts, migrations, rollout, monitoring, stop conditions and recovery |
| G7 closure | Task owner | Updated records, commands and outcomes, remaining gaps, handoff and cleanup |

## Browser test and repair profile

For every coherent change affecting browser behavior, after focused tests and build, automatically run affected journeys, including after repairs and integration. Use the installed production dsphere-agent skill, its verified stdio MCP connector and DSphere Browser. Follow the pinned setup guidance and current upstream instructions before an authorized installation. An available skill alone proves no connection. Record package, connector, browser instance, application build marker and loaded revision separately.

- The test URL, fixture identity, browser instance, build/start/reload commands and test data reset procedure are **pending** from the integration owner before browser work. Restrict the first environment to a controlled test publisher with synthetic fixtures. Allow only declared disposable draft, upload and mock-submit effects in that fixture. No production writes, real publication or paid generation. Missing prerequisites block applicable G4.
- Reserve a dedicated instance, isolated profile, ports, workspace database and output directory. Use a five-minute limit per acceptance run and at most three repair iterations per task, with tighter MCP limits honored. Compare loaded build against expected revision and package digest. Verify the actual controls, negative cases, reload persistence and adjacent flows, then inspect the same run's receipts, logs and errors. Use the wizard for repeated records.
- For a confirmed in-scope defect, diagnose the owner, add the new independent regression and integration coverage, repair the invariant, rerun focused checks, rebuild, verify identity and repeat the original and affected cases automatically. No alternate browser, guessed page targets, injected findings or lower success threshold.
- Stop effects on uncertain outcomes, permission problems, user cancellation or missing prerequisites. Reconcile read-only. Stop when the budget expires. Record sanitized evidence and blockers in `docs/FS-<id>/verification.md`. Resolve owned runs, remove only owned fixtures via the agreed reset, close owned pages and release reservations. No browser run for design documents alone.

## Collaboration

Before parallel writing, agree on contracts and error semantics. Assign one integrator and one owner per disjoint task. Use separate branches and worktrees after Git setup, and an untracked reservation ledger under the common Git directory with task, baseline, scope, branch, owner, heartbeat and shared resource leases. Enforce exclusivity for runtime changes with actual locks. Confirm stale claims before reassignment. Hand off changes, contract impact, command results, artifact identity, unresolved risk and cleanup. Integrator alone combines changes, checks the integrated revision and coordinates generated outputs. No automatic push, release or production authority.
