# FS-001 • Design verification

This page preserves the original design-stage results. See [Desktop implementation and verification](implementation.md) for the initial client and [social integration evidence](social-implementation.md) for version 0.2.

**Scope**   Local planning documents, working agreement and an offline interactive design study. The starting project directory was empty and had no Git repository. There is no application revision or loaded product build. No commits, deployments, external posts, software installations or account changes were performed.

## Evidence collected

| Check | Procedure and outcome |
|---|---|
| Baseline | From project root, `pwd`, `ls -la`, `find . -type f` and `cat AGENTS.md` inspected the workspace and resulting guide. `git status --short` reported no Git repository. There is no tracked diff. Review scope is the [index](../../README.md), guide, planning documents, data contract and prototype, and the [design gallery](design/README.md) with 34 SVG and 34 PNG files. |
| Standard | In the standards checkout, `git remote -v`, `git status --short --branch`, `git rev-parse HEAD`, `git ls-remote origin HEAD` and `git show` for the pinned documents established the [adopted source](../engineering-standards/adoption.md). Local and remote HEAD matched. A local standards edit was excluded. |
| Design references | Read desktop process, agent catalog, command detection and runtime registration source. Reviewed the installed dsphere-agent skill and setup references. Reviewed official X and LinkedIn restrictions linked in the [brief](product.md). Other live site permissions remain unverified. |
| Documentation | From project root, an in-memory Python 3 check resolved relative Markdown links, checked UTF-8, code fences, table columns and trailing whitespace, and scanned all authored files for excluded references and local paths. A separate Git check verified each pinned standards link against the source tree. No application scripts or dependencies were added. |
| Design interactions | From project root, `node` v22.23.5 with locally available jsdom 20.0.3 ran an ephemeral in-memory DOM harness. Covered workspace navigation, source linking, five channel variants, engine selection, sample edit, media selection, literal display of markup, two-target preparation, checklist readback, edited version invalidation, blank-content blocking, the simulated uncertain-outcome recovery flow, OS frame switch, navigation and inspector toggles and keyboard entry to Review. Additional tests passed for per-post engine selection, changed approvals, disconnect/reconnect, post verification, metric refresh, unread state, unavailable metrics, account pull, push, skipped and resolved conflicts and switching between English and Simplified Chinese. This check does not assess visual layout or real browser behavior. |
| Account directory | Compared the embedded JSON with [platforms.json](platforms.json). Checked 60 unique entries, both name fields, HTTPS prefixes and path data. Exercised bilingual searches, domain matching, manual creation, invalid input, duplicate detection, account switching and a new destination in Studio. Checked account logo presence. No live verification of the entire URL list or site support. |
| Agent and model identity | Exercised the logo-bearing picker buttons, settings, suggestions, approval, pending and verified receipts and monitor in the DOM. Checked that each sample engine name and model identifier had an adjacent SVG. Reviewed refreshed window exports for both OS styles. Production logo registration, OS notifications and persistence remain design requirements. |
| Accounts | Checked one navigator entry, one document tab and a shared roster in the add and preview flows. Tested cancellation, language switching, unlinked rows, pull of a Work-only record, conflicts, repeated preview and use of an imported account in Studio. |
| Browser identity | Checked the local DSphere Browser logo in the navigator, document tab, setup page and status bar. Reviewed the installation and connection labels in both languages. |
| Setup pages | A separate jsdom walkthrough in both languages compared the embedded catalogs against the JSON files, inspected 47 official agent URLs and logo references, checked simulation filters and rescans, and selected all 49 model entries across 24 presets for 20 providers. Exercised a rejected workspace label, region reset, Studio preview, seven DSphere states, explicit instance selection and OS-specific guides. |
| Reference review | Consulted first-party provider, tool and DSphere setup guidance linked in [setup](setup.md) and the two catalogs. Some key portals and installer pages require login or were unreachable directly. Links include publisher landing pages and official setup guides. No download, device scan, installation, live key test, model entitlement check or real browser detection was performed. |
| Local database design | Ran the [example schema](data.md) with Python 3 and SQLite 3.54.0 in a disposable local database. WAL mode, DSphere-only source constraint, duplicate rejection, cross-brand foreign keys, missing versus zero, interrupted transaction rollback, offline reopen and integrity checks passed. The temporary database was removed. No product database was created. |
| Data-source UI | Checked the bilingual demo for local SQLite labels and last-saved status with refresh unavailable. Updated the Trends and Published posts designs to show DSphere and local storage. The HTML study still uses fictional in-memory data. |
| Desktop visual design | Rendered 34 SVG window designs with locally available sharp 0.34.5 via Node. Checked 3840 × 2400 output dimensions, parsed SVG sources and inspected scaled previews for legibility, clipping and overlaps. These are design exports with simulated window frames. No native app was built or run. |

### Reproduce the walkthrough

1. Open [the design study](studio.html) locally. Switch through the five channels. Change one draft, then return to it and confirm only that version changed.
2. In Agents & models select Codex, return to Studio and try the sample edit. In Media select a different asset. No actual model or file is used.
3. Open Review and select two destinations. Prepare the handoffs. Open a checklist, revise that version, then return to Calendar. Only the other prepared checklist should remain.
4. In Connections step through the simulated connection and draft approval. After the timeout, check saved drafts. The display should show one verified sample draft and no second submit.
5. In Review, try DSphere publishing. Confirm a missing engine disables approval and that changing it clears approval. Simulate submit, disconnect, reconnect and verify readback. Open the monitor and check counts and unread filters.
6. Open Accounts and choose Preview sync in the same list. Select a pull and push, leave the conflict unresolved and apply. Preview again and resolve the conflict. Check both values agree.
7. Switch between English and 简体中文. Check the editable post and engine selections remain unchanged.
8. In Accounts, select Add account. Search for REDnote, select the matching service, check the site and enter a fictional account name and public ID. Save and choose Use in Studio. Check the logo beside the new account and try to save the same ID again.
9. Open the writing and publishing pickers. Check the logos beside each name before selecting, after changing languages and in a simulated receipt.
10. In Local agents, inspect a tool, filter by status, reset results and simulate a scan. Check the version, logo and official URL.
11. In LLM providers, try a region change and review the base address, key portal and model choices. Preview a model in Studio.
12. In DSphere Browser, choose a sample and check again. Switch OS frames, compare missing browser with failed discovery, then select an instance in the multi-browser scenario.
13. Reload to clear the sample state. The prototype does not save or publish anything.

## Decision boundaries

- G0 applies to the requested local design scope. The audience, browser restriction, manual fallback and future open-source intent are recorded.
- G1 and G2 are draft material for the project owner and technical owner. The [decision register](delivery.md) lists dependencies before implementation. No product readiness approval is inferred.
- G3 and G4 product gates have no application artifact to exercise. The mockup check is separate. DSphere connectivity, browser acceptance, actual account eligibility, Work Portal sync, live post monitoring, full localization coverage, agent isolation, vault behavior, packaged OS builds, performance, usability and media output remain untested.
- G5 and G6 are inapplicable to this local design delivery. No merge or release was requested. No independent reviewer was involved.
- G7 covers these local design deliverables only. The next scoped work is FS-001-T01 after applicable readiness decisions. There is no claim of product compliance or release readiness.
