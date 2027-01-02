import { videoSchema } from '../video/schema'
import type { DatabaseSync } from 'node:sqlite'

// Additive, idempotent FS-002 tables. Keeps PRAGMA user_version=5 compatible with
// existing workspace profiles while enforcing strict workspace isolation via FKs.
export const operationsSchema = `
${videoSchema}
CREATE TABLE IF NOT EXISTS brand_playbooks (
  brand TEXT PRIMARY KEY REFERENCES brands(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  positioning TEXT NOT NULL DEFAULT '',
  tone_tags TEXT NOT NULL DEFAULT '[]',
  languages TEXT NOT NULL DEFAULT '["zh-CN","en"]',
  pillars_json TEXT NOT NULL DEFAULT '[]',
  rules_json TEXT NOT NULL DEFAULT '[]',
  facts_json TEXT NOT NULL DEFAULT '[]',
  faqs_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  pillar TEXT NOT NULL DEFAULT '',
  source_brief TEXT NOT NULL DEFAULT '',
  source_revision INTEGER NOT NULL DEFAULT 1 CHECK(source_revision > 0),
  source_url TEXT NOT NULL DEFAULT '',
  session_id TEXT NOT NULL DEFAULT '',
  asset_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(brand, id)
) STRICT;
CREATE INDEX IF NOT EXISTS campaigns_by_brand ON campaigns(brand, updated_at DESC);

CREATE TABLE IF NOT EXISTS campaign_variants (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  source_revision_at_edit INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'publish',
  engine TEXT NOT NULL DEFAULT '',
  scheduled_at INTEGER,
  stagger_minutes INTEGER NOT NULL DEFAULT 0,
  asset_ids_json TEXT NOT NULL DEFAULT '[]',
  manually_edited INTEGER NOT NULL DEFAULT 0,
  last_delivery_id TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  UNIQUE(brand, campaign_id, account_id),
  FOREIGN KEY(brand, campaign_id) REFERENCES campaigns(brand, id) ON DELETE CASCADE,
  FOREIGN KEY(brand, account_id) REFERENCES accounts(brand, id) ON DELETE CASCADE
) STRICT;

CREATE TABLE IF NOT EXISTS asset_metadata (
  brand TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  rights TEXT NOT NULL DEFAULT '',
  aspect_ratio TEXT NOT NULL DEFAULT '',
  duration_sec REAL,
  cover_frame_ms INTEGER,
  parent_asset_id TEXT NOT NULL DEFAULT '',
  packager_kind TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY(brand, asset_id),
  FOREIGN KEY(brand, asset_id) REFERENCES assets(brand, id) ON DELETE CASCADE
) STRICT;

CREATE TABLE IF NOT EXISTS comment_triages (
  brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  watch_id TEXT NOT NULL REFERENCES watches(id) ON DELETE CASCADE,
  comment_key TEXT NOT NULL,
  category TEXT NOT NULL,
  priority TEXT NOT NULL,
  matched_faq_id TEXT NOT NULL DEFAULT '',
  engine TEXT NOT NULL DEFAULT 'local-rules',
  manual_override INTEGER NOT NULL DEFAULT 0,
  triaged_at INTEGER NOT NULL,
  PRIMARY KEY(brand, watch_id, comment_key)
) STRICT;

CREATE TABLE IF NOT EXISTS audience_notes (
  brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  author TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(brand, platform, author)
) STRICT;

CREATE TABLE IF NOT EXISTS benchmark_accounts (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  label TEXT NOT NULL,
  handle TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE(brand, id)
) STRICT;

CREATE TABLE IF NOT EXISTS benchmark_posts (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL,
  benchmark_id TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  metrics_json TEXT NOT NULL DEFAULT '{}',
  hook_tag TEXT NOT NULL DEFAULT '',
  observed_at INTEGER NOT NULL,
  source TEXT NOT NULL CHECK(source = 'dsphere-agent'),
  FOREIGN KEY(brand, benchmark_id) REFERENCES benchmark_accounts(brand, id) ON DELETE CASCADE
) STRICT;
CREATE INDEX IF NOT EXISTS benchmark_posts_lookup ON benchmark_posts(brand, observed_at DESC);

CREATE TABLE IF NOT EXISTS schedule_slots (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL,
  account_id TEXT NOT NULL,
  weekday INTEGER NOT NULL CHECK(weekday >= 0 AND weekday <= 6),
  time_hhmm TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(brand, account_id) REFERENCES accounts(brand, id) ON DELETE CASCADE
) STRICT;

CREATE TABLE IF NOT EXISTS operator_playbooks (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  template_key TEXT NOT NULL,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  schedule_hhmm TEXT NOT NULL DEFAULT '',
  engine TEXT NOT NULL DEFAULT '',
  config_json TEXT NOT NULL DEFAULT '{}',
  last_run_at INTEGER,
  last_status TEXT NOT NULL DEFAULT '',
  last_summary TEXT NOT NULL DEFAULT '',
  UNIQUE(brand, template_key),
  UNIQUE(brand, id)
) STRICT;

CREATE TABLE IF NOT EXISTS playbook_runs (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL,
  playbook_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  status TEXT NOT NULL,
  steps_json TEXT NOT NULL DEFAULT '[]',
  summary TEXT NOT NULL DEFAULT '',
  FOREIGN KEY(brand, playbook_id) REFERENCES operator_playbooks(brand, id) ON DELETE CASCADE
) STRICT;
CREATE INDEX IF NOT EXISTS playbook_runs_recent ON playbook_runs(brand, started_at DESC);
`

export function ensureOperationsSchema(db: DatabaseSync) {
  db.exec(operationsSchema)
}
