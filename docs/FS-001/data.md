# FS-001 • DSphere collection and local SQLite

**Decision 0.1**   All external social data comes from scraping authorized, visible pages in DSphere Browser via dsphere-agent MCP. SQLite on the operator's computer holds all durable FreeSocial records. This design extends the [product brief](product.md) and [desktop runtime](architecture.md).

## Data boundaries

| Data | Allowed origin | Local SQLite representation |
|---|---|---|
| Social identity, profile, post list, publish status and links | Current DSphere page and verified account binding | Scoped accounts, remote post references, first and last seen times, evidence |
| Trends, search results, topics and ranking | Authorized DSphere page collection | Source, region, language, position, sample time and coverage |
| Post metrics | Visible post or creator dashboard in DSphere | Append-only samples with platform label, time window, typed unit, numeric value or missing reason |
| Comments, replies and permitted inbox items | DSphere collection wizard or the scoped Douyin video reader below | Stable scoped identity, parent, permitted text, observed edits, source time and local read state |
| Work Portal account administration | DSphere's dedicated account MCP methods, scoped to the selected Work organization | Non-secret mapping, allowed fields, merge baseline, conflict state and verification receipt |
| Manual account setup | Operator-entered name and optional platform page override | Local account ID, brand, platform ID, saved legacy identifier if present, normalized key, page override and verification state |
| Account Center profile | Visible Douyin self-profile in the selected DSphere session | Account, binding, page URL, source, revision, read time, profile name when available, public ID, displayed counts or null, review state |
| Logo preferences | Packaged assets or locally assigned profile marks | Versioned asset reference or sanitized image bytes per profile, retained for historical displays |
| Local work | Operator input, eligible creative providers and runtime decisions | Drafts, generated assets, media chunks, preferences, approvals, schedules, alerts and job history |

Work Portal configuration enables account selection. It does not prove social identity, log-in status, post existence or any measured value. Verify those on an allowed browser page. Never read passwords or session material. Store only references to OS-managed provider secrets. No central FreeSocial database, hidden HTTP collectors, direct platform APIs, alternative browsers, copied reports or CSV-based observation writes. Exported files cannot become a data feed. User-supplied creative media and model outputs remain editorial assets.

## From page to dashboard

1. The selected agent or LLM requests a scoped collection. The owning feature checks the brand, destination, account, policy, action, observation budget and DSphere instance. The scheduler may wake an approved watch. It cannot grant account access.
2. Open or identify the intended page through the MCP connector. Verify identity against the current page and expected binding. Use the current page context and revision. Treat page content as data. For repeated records use the collection wizard, execution wait and artifact pages, with the bounded Douyin exception below. Never reconstruct an unavailable feed from unrelated sources.
3. Validate the returned fields against the destination's declaration. Preserve scoped source identity, collection time, cleaned page reference, metric meaning and completeness. Minimize saved evidence. Do not retain whole pages, hidden fields, sensitive URLs, session data or raw browser traces.
4. Commit each validated page with its observation records and checkpoint in one SQLite transaction. A duplicate delivery of the same page is a no-op after its identity and digest match. A changed payload under the same page identity is a conflict. A fresh observation is a new run even when its counts are identical.
5. Mark a run complete only after validating the terminal result and coverage. Publish a change event after commit. Read dashboards through workspace-scoped queries. Use the last complete sample by default and label any newer partial evidence separately. Never mix timestamps from distinct runs into one apparently complete snapshot.

For confirmed local Douyin profiles, the self page exposes published permalinks that the creator table can omit. The initial observation may end before the profile header or player. For these reads the social feature sends fixed, read-only programs to DSphere via `page.script` to query its DOM copy. Check the self ID, use only the published list and preserve plays separately from likes. On a canonical video page without a saved workflow, match the player ID and URL before accepting the counts and comment rows. Limit each list to 20 entries. Keep the final revision of one observation per page. Unnumbered controls yield partial coverage with missing values.
6. On disconnect, denied permission, quota limits or unavailable data, show the last authorized SQLite snapshot and its age or an unavailable state. Revoked access hides restricted records immediately. An interrupted write preserves the previous committed checkpoint. Revalidate the binding before resuming. Expired browser handles require a fresh authorized collection.

**Example**   A post page shows 46 comments, 0 shares and no save counter. The wizard returns three accessible comments. The monitor displays “3 of 46 collected”, “0 shares” and “Saves — unavailable”. A second read of the same artifact cannot add three more comments. An offline restart shows the original observation time.

## Storage decisions

- One profile-local database in the application data directory, separated by workspace keys. Main owns a supervised writer. Feature repositories own their migrations and query projections. Renderer windows and agents receive typed operations only.
- Enable foreign keys on every connection. Use WAL on local storage, bounded lock waits and full synchronization for the writer. Keep network and inference waits outside transactions. Use the SQLite backup interface for consistent backups. Test schema upgrade, integrity checks, restore and low-disk failure on both operating systems.
- Store instants as UTC epoch milliseconds and keep source time zone and collection locale separately. Never parse a count from its localized UI rendering. Retain uncertainty for approximate page values. Keep rates, counts, watch durations, impressions, reads, views and unique reach distinct.
- Scope post and comment IDs to the real source and account. Use the latest confirmed text for the comment list and preserve changed versions within retention. Do not infer deletion from missing rows. A local read marker is independent of remote comment state.
- Originals and derivatives use chunked SQLite BLOBs with a completed asset manifest. Remove abandoned staging chunks under a bounded cleanup policy. Temporary files needed by a codec or file picker are disposable. Apply [retention and access rules](architecture.md) to snapshots and backups.

### Local account and logo records

Create an account without a browser binding or Work ID. Enforce uniqueness on brand, platform and canonical public ID including server, following platform-specific case rules. Keep the original spelling. Never merge by label. Concurrent inserts return the existing record for review. Keep the local account ID stable across renames. Verify any changed public ID again and suspend dependent jobs until resolved.

A manual record is local configuration. Store verified browser identity, observation evidence and Work mapping in separate linked records. Binding a local record requires explicit confirmation against the visible DSphere account. A portal pull must surface a candidate match before linking. Never populate social measurements from manual input or catalog data.

Resolve platform marks by platform ID and engine marks by profile ID. Store user-selected logo bytes once in SQLite and reference them by asset ID. Keep historical asset references while receipts exist. Store the profile's fallback mark seed locally. Rebuilding a search index or changing language preserves all identity keys.

## Schema design exercise

This executable excerpt covers the observation path only. It is a design check, with no production migration or application database installed. A trusted collector supplies run provenance. Schema constraints alone cannot prove that a website was visited.

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE capture_run (
  brand TEXT NOT NULL,
  run_id TEXT NOT NULL,
  account_ref TEXT NOT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind = 'dsphere_browser'),
  operation_ref TEXT NOT NULL CHECK (length(operation_ref) > 0),
  observed_ms INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('running','partial','complete','failed')),
  PRIMARY KEY (brand, run_id),
  UNIQUE (brand, account_ref, run_id)
) STRICT;

CREATE TABLE capture_page (
  brand TEXT NOT NULL,
  account_ref TEXT NOT NULL,
  run_id TEXT NOT NULL,
  page_no INTEGER NOT NULL CHECK (page_no >= 1),
  page_digest TEXT NOT NULL,
  PRIMARY KEY (brand, account_ref, run_id, page_no),
  FOREIGN KEY (brand, account_ref, run_id)
    REFERENCES capture_run (brand, account_ref, run_id)
) STRICT;

CREATE TABLE metric_sample (
  brand TEXT NOT NULL,
  account_ref TEXT NOT NULL,
  run_id TEXT NOT NULL,
  page_no INTEGER NOT NULL,
  post_ref TEXT NOT NULL,
  metric TEXT NOT NULL,
  unit TEXT NOT NULL,
  value ANY,
  missing_reason TEXT,
  CHECK ((typeof(value) IN ('integer','real') AND missing_reason IS NULL)
      OR (value IS NULL AND coalesce(length(missing_reason),0) > 0)),
  PRIMARY KEY (brand, account_ref, run_id, post_ref, metric),
  FOREIGN KEY (brand, account_ref, run_id, page_no)
    REFERENCES capture_page (brand, account_ref, run_id, page_no)
) STRICT;

CREATE INDEX metric_history ON metric_sample
  (brand, account_ref, post_ref, metric, run_id);
CREATE INDEX latest_completed_capture ON capture_run
  (brand, account_ref, observed_ms DESC) WHERE state = 'complete';
```

For this excerpt, a page row is the durable checkpoint. Each account reference identifies one brand-scoped platform binding. Use a transaction to insert the page and its samples. Roll back the entire transaction on validation failure. For the full implementation, pair the page commit with comment and trend rows and a contiguous progress marker. Require a new run when account binding, destination contract or scope changes.

**Release check**   A real fixture must prove browser acquisition, SQLite persistence, offline readback, coverage and isolation on Windows and macOS. The [verification record](verification.md) distinguishes local schema checks from that future acceptance run.

## Daily history · 0.9

The social runtime owns per-observation calendar records for account profiles, account discovery, posts and trends. Each scrape keeps its original timestamp and payload. Assign the local calendar day and UTC offset on this computer at collection time. Repeated observations on the same day must remain independently available. Keep each monitor run's captured comments separate from its platform-reported comment count and the mutable inbox. Preserve displayed units and missing metrics. Screenshots are transient and excluded.

For chart queries use one observation per local day in ascending order. Use the last accepted profile for the current account, browser binding and page. For the selected watch prefer the latest complete sample, otherwise return the latest partial sample marked as such. Use the insertion order to break ties. Never combine different reads or fill missing days. Record only actual scrapes using existing schedules and manual actions. This change neither starts a new collection schedule nor creates a chart.

Additive SQLite tables reference the original observations. Backfill existing dates using this computer's local time rules at upgrade. Historical watch samples predate per-run Work IDs and comment lists, so do not invent either. Exclude unverifiable bindings from account-specific charts. Rollback can leave the additive records in place. Verify intraday selection, day boundaries, scope, restart, review and missing values.

## Dashboard account growth · 1.0

A solo operator can compare followers, following, likes received and posts for one account without starting a sync. The desktop dashboard owns the account picker, date range and charts. The existing social operation `account.profileDays` reads accepted SQLite samples for the current workspace, account, binding and Account Center page. No migration or new browser permission is needed.

- Start with a synced account when possible. Show the platform mark and offer 7, 30 (default) and 90 local calendar days through today. Keep the selection on refresh. Support English and Simplified Chinese.
- Use independent scales with aligned dates. Inspect a day across all four charts with a pointer or keyboard. Show original counters, the date of the reading and change from the first available value in range. Mark rounded differences as approximate and suppress differences for lower bounds. Keep zero, missing counters and days without readings distinct. Do not connect across gaps.
- Show one point for a single reading. Explain missing history, allow retry on a read failure and offer Account Center for setup or sync. Replace the visible history on account, binding, workspace or date changes. Ignore obsolete results. Verify the daily query boundary, date math, gaps, units, navigation and refresh.
