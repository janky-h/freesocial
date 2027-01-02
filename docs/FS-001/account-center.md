# FS-001 · Account Center 0.6

The Accounts renderer and workspace operations own setup. A platform and account name suffice for local creation. Work imports use the selected Work record. Existing identifiers remain available to publishing and monitoring, and a display-name edit cannot replace a stored identifier. Changing an account page never grants publishing permission.

Selecting an account opens its detail page. Editing still uses the right drawer. The account page URL defaults to a bundled self-profile or creator destination. An operator can use a platform profile URL without entering a separate username. When a preset is unavailable, show the platform home as such.

The social runtime resolves the target from the active workspace, checks the binding and opens the account page through DSphere. A local binding uses the default session. Work links use their exact managed account. Manual-only platforms allow navigation without collection. Douyin self-profile reads are user initiated. Validate page and session before extracting visible profile fields. Save observations to SQLite with source and time. Show missing counts as unavailable and keep compact counts as displayed. Require confirmation before associating an unfamiliar identity with a row. Never infer ownership, sign-in or permission to publish from a sample.

The additive SQLite tables live beside the existing account and session schema. Account records and browser bindings use their existing keys. Rollback removes only the new UI and operations and can retain the tables. Fixtures cover name-only setup, legacy ID preservation, Work imports, navigation, cross-site rejection and Douyin page evidence.

## Dashboard visibility · 0.6

The Dashboard previously queried deliveries and watches only. Account Center could show saved profile counters while the same workspace's Dashboard showed no observations. The social runtime owns the shared SQLite read and the Dashboard owns presentation. A dashboard refresh must include the latest accepted profile per active account, even without a monitor. Match the workspace, current browser, managed account and page. Skip pending links and unreviewed reads. Preserve zero, missing and compact counts. Show the read time and open the matching Account Center on selection. Keep monitor reach separate. Dashboard reads require no browser action or schema change.

### Dashboard identity

A saved profile row represents one account. Show its platform logo once beside the workspace name. Align the nickname and public ID underneath as labeled details in the active language. Omit repeated values. Opening the row still leads to the same Account Center.

## Account opening panel · 0.6

Opening a bound account from the roster or Account Center shows a right-side panel immediately. Show queued, checking browser, optional launch and Work access, opening, preview, and session verification as they occur. Keep the final result and actionable errors visible until dismissed. A confirmed tab and a verified sign-in are separate results. Never repeat an uncertain open.

The social feature owns the open operation. Its optional progress port sends events scoped to the request, account, workspace and queued job. The connector pairs DSphere's verified viewport JPEG with its matching receipt. Only the returned tab in the selected browser may supply a frame. Start capture when DSphere identifies the selected tab. Refresh during managed opening and automatic sign-in, wait for the tab to settle, and keep refreshing through session verification. Show one final eligible frame. Retain only the latest frame in panel memory. No frame count or separate preview lifetime limits apply. Respect the parent operation deadline and stop on cancellation, dismissal, stale binding or loss of tab authority. Suppress sign-in walls. Missing images or a blocked preview must not reverse an open result. The existing typed event bridge carries updates without a new IPC endpoint. Older callers can omit progress. No database migration or screenshot storage is needed. Rollback can remove the panel and optional observer together.
