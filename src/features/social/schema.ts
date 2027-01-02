export const upgrade = `
ALTER TABLE work_links ADD COLUMN baseName TEXT;
ALTER TABLE work_links ADD COLUMN requestedName TEXT;
ALTER TABLE work_links ADD COLUMN token TEXT;
CREATE TABLE work_creations (brand TEXT NOT NULL,id TEXT PRIMARY KEY, instance TEXT NOT NULL,appId TEXT NOT NULL,request TEXT NOT NULL,operation TEXT, FOREIGN KEY(brand,id) REFERENCES accounts(brand,id)) STRICT;
CREATE TABLE deliveries(
 id TEXT PRIMARY KEY,brand TEXT NOT NULL,doc TEXT NOT NULL,revision INTEGER NOT NULL,account TEXT NOT NULL,
 binding TEXT NOT NULL,engine TEXT NOT NULL,identity TEXT NOT NULL,instance TEXT NOT NULL,due INTEGER NOT NULL,
 state TEXT NOT NULL,created INTEGER NOT NULL,attempt INTEGER,reference TEXT,evidence TEXT,error TEXT,
 FOREIGN KEY(brand,doc,revision) REFERENCES revisions(brand,id,revision),FOREIGN KEY(brand,account) REFERENCES accounts(brand,id)
) STRICT;
CREATE UNIQUE INDEX single_delivery ON deliveries(brand,doc,revision) WHERE state NOT IN ('blocked','cancelled');
CREATE UNIQUE INDEX one_pending_delivery ON deliveries(brand,doc) WHERE state IN ('scheduled','preparing','uncertain');
CREATE TABLE watches(
 id TEXT PRIMARY KEY,brand TEXT NOT NULL,kind TEXT NOT NULL,url TEXT NOT NULL,account TEXT NOT NULL,binding TEXT NOT NULL,
 engine TEXT NOT NULL,identity TEXT NOT NULL,interval INTEGER NOT NULL DEFAULT 0,due INTEGER,error TEXT,
 anchor TEXT,threshold INTEGER, UNIQUE(brand,account,kind,url),FOREIGN KEY(brand,account) REFERENCES accounts(brand,id)
) STRICT;
CREATE TABLE samples(
 id TEXT PRIMARY KEY,watch TEXT NOT NULL REFERENCES watches(id),at INTEGER NOT NULL,source TEXT NOT NULL CHECK(source='dsphere-agent'),url TEXT NOT NULL,revision TEXT NOT NULL,instance TEXT NOT NULL,engine TEXT NOT NULL,
 metrics TEXT NOT NULL,items TEXT NOT NULL,partial INTEGER NOT NULL
) STRICT;
CREATE INDEX recent_samples ON samples(watch,at DESC);
CREATE TABLE comments(watch TEXT NOT NULL REFERENCES watches(id),key TEXT NOT NULL,author TEXT NOT NULL,body TEXT NOT NULL,posted TEXT NOT NULL,firstSeen INTEGER NOT NULL,seen INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(watch,key)) STRICT;
PRAGMA user_version=3;`

export function applyUpgradeV5(db: import('node:sqlite').DatabaseSync) {
  db.exec(`
CREATE TABLE IF NOT EXISTS browser_bindings(
 brand TEXT NOT NULL,
 id TEXT NOT NULL,
 instance TEXT NOT NULL,
 session_status TEXT NOT NULL DEFAULT 'unchecked',
 verified_at INTEGER,
 PRIMARY KEY(brand,id),
 FOREIGN KEY(brand,id) REFERENCES accounts(brand,id)
) STRICT;`)
  const has = (table: string, col: string) =>
    (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some(
      (c) => c.name === col
    )
  if (!has('deliveries', 'batch_id')) db.exec('ALTER TABLE deliveries ADD COLUMN batch_id TEXT;')
  if (!has('deliveries', 'mode'))
    db.exec("ALTER TABLE deliveries ADD COLUMN mode TEXT NOT NULL DEFAULT 'publish';")
  if (!has('deliveries', 'progress')) db.exec('ALTER TABLE deliveries ADD COLUMN progress TEXT;')
  db.exec(`
DROP INDEX IF EXISTS one_pending_delivery;
CREATE UNIQUE INDEX one_pending_delivery ON deliveries(brand,doc) WHERE state IN ('scheduled','preparing','uncertain','needs_user');`)
  if (!has('watches', 'workflow_id')) db.exec('ALTER TABLE watches ADD COLUMN workflow_id TEXT;')
  if (!has('watches', 'alert_metric')) db.exec('ALTER TABLE watches ADD COLUMN alert_metric TEXT;')
  if (!has('comments', 'lastSeen')) db.exec('ALTER TABLE comments ADD COLUMN lastSeen INTEGER;')
  if (!has('comments', 'remote_id')) db.exec('ALTER TABLE comments ADD COLUMN remote_id TEXT;')
  db.exec('PRAGMA user_version=5;')
}

export function ensureDeliveryProgress(db: import('node:sqlite').DatabaseSync) {
  const cols = db.prepare('PRAGMA table_info(deliveries)').all() as Array<{ name: string }>
  if (!cols.some((c) => c.name === 'progress'))
    db.exec('ALTER TABLE deliveries ADD COLUMN progress TEXT;')
}

// Session observations must never create or replace a binding, especially for Work accounts.
export const accountSessionSchema = `
CREATE TABLE IF NOT EXISTS account_pages (
  brand TEXT NOT NULL, id TEXT NOT NULL, url TEXT NOT NULL,
  PRIMARY KEY(brand,id), FOREIGN KEY(brand,id) REFERENCES accounts(brand,id) ON DELETE CASCADE
) STRICT;
CREATE TABLE IF NOT EXISTS account_profiles (
  brand TEXT NOT NULL, id TEXT NOT NULL, sample TEXT PRIMARY KEY, instance TEXT NOT NULL,
  work_id TEXT NOT NULL, source TEXT NOT NULL CHECK(source='dsphere-agent'), url TEXT NOT NULL,
  revision TEXT NOT NULL, observed_at INTEGER NOT NULL, details TEXT NOT NULL,
  accepted INTEGER NOT NULL DEFAULT 0, FOREIGN KEY(brand,id) REFERENCES accounts(brand,id) ON DELETE CASCADE
) STRICT;
CREATE INDEX IF NOT EXISTS account_profile_lookup ON account_profiles(brand,id,accepted,observed_at DESC);
CREATE TABLE IF NOT EXISTS account_sync_schedules (
  brand TEXT NOT NULL, id TEXT NOT NULL, revision TEXT NOT NULL, minutes INTEGER NOT NULL CHECK(minutes>0),
  instance TEXT NOT NULL, work_id TEXT NOT NULL, url TEXT NOT NULL, reference TEXT,
  due INTEGER, last_attempt INTEGER, error TEXT, PRIMARY KEY(brand,id),
  FOREIGN KEY(brand,id) REFERENCES accounts(brand,id) ON DELETE CASCADE,
  FOREIGN KEY(reference) REFERENCES account_profiles(sample) ON DELETE CASCADE
) STRICT;
CREATE INDEX IF NOT EXISTS account_sync_due ON account_sync_schedules(due,brand);
CREATE TABLE IF NOT EXISTS account_sessions (
  brand TEXT NOT NULL, id TEXT NOT NULL, instance TEXT NOT NULL, work_id TEXT NOT NULL,
  status TEXT NOT NULL, verified_at INTEGER NOT NULL, PRIMARY KEY(brand,id),
  FOREIGN KEY(brand,id) REFERENCES accounts(brand,id) ON DELETE CASCADE
) STRICT;
CREATE TRIGGER IF NOT EXISTS invalidate_account_session AFTER UPDATE OF handle,label ON accounts
BEGIN DELETE FROM account_sessions WHERE brand=NEW.brand AND id=NEW.id; END;
CREATE TRIGGER IF NOT EXISTS invalidate_unlinked_session AFTER DELETE ON work_links
BEGIN DELETE FROM account_sessions WHERE brand=OLD.brand AND id=OLD.id; END;
`

export const platformTrendSchema = `
CREATE TABLE IF NOT EXISTS platform_trends (
  brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  url TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  interval_minutes INTEGER NOT NULL DEFAULT 60,
  due INTEGER,
  last_attempt INTEGER,
  error TEXT,
  PRIMARY KEY (brand, platform)
) STRICT;
CREATE INDEX IF NOT EXISTS platform_trends_due ON platform_trends(enabled, due, brand);
CREATE TABLE IF NOT EXISTS platform_trend_samples (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL,
  platform TEXT NOT NULL,
  at INTEGER NOT NULL,
  source TEXT NOT NULL CHECK(source='dsphere-agent'),
  url TEXT NOT NULL,
  revision TEXT NOT NULL,
  instance TEXT NOT NULL,
  items TEXT NOT NULL,
  partial INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (brand, platform) REFERENCES platform_trends(brand, platform) ON DELETE CASCADE
) STRICT;
CREATE INDEX IF NOT EXISTS platform_trend_samples_lookup
  ON platform_trend_samples(brand, platform, at DESC);
`

// Keep the calendar beside the immutable source rows. Older clients can still write
// the original tables, and the triggers stamp the day in the same transaction.
export function ensureDailyHistory(db: import('node:sqlite').DatabaseSync) {
  const ready = db
    .prepare(
      `SELECT count(*) AS n FROM sqlite_master
    WHERE type='trigger' AND name IN ('stamp_profile_days','stamp_watch_days')`
    )
    .get()
  if (ready?.n === 2) return
  db.exec(`
    CREATE TABLE IF NOT EXISTS profile_days (
      sample TEXT PRIMARY KEY REFERENCES account_profiles(sample) ON DELETE CASCADE,
      day TEXT NOT NULL, offset_minutes INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS watch_days (
      sample TEXT PRIMARY KEY REFERENCES samples(id) ON DELETE CASCADE,
      day TEXT NOT NULL, offset_minutes INTEGER NOT NULL,
      work_id TEXT, captured_comments TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS profile_days_by_date ON profile_days(day);
    CREATE INDEX IF NOT EXISTS watch_days_by_date ON watch_days(day);
  `)
  for (const [parent, key, time, calendar] of [
    ['account_profiles', 'sample', 'observed_at', 'profile_days'],
    ['samples', 'id', 'at', 'watch_days']
  ]) {
    const stamp = (prefix: string) => {
      const seconds = `(${prefix}${time}/1000)`
      return `${prefix}${key}, date(${seconds},'unixepoch','localtime'),
        (unixepoch(${seconds},'unixepoch','localtime') - ${seconds})/60`
    }
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS stamp_${calendar} AFTER INSERT ON ${parent}
      BEGIN
        INSERT INTO ${calendar}(sample, day, offset_minutes) VALUES(${stamp('NEW.')});
      END;
      INSERT OR IGNORE INTO ${calendar}(sample, day, offset_minutes)
      SELECT ${stamp('')} FROM ${parent};
    `)
  }
}
