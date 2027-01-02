import type { DatabaseSync } from 'node:sqlite'

export const contentSchema = `
CREATE TABLE IF NOT EXISTS content_sessions(
 id TEXT PRIMARY KEY,
 brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 engine TEXT NOT NULL,
 model TEXT,
 effort TEXT,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS content_messages(
 id TEXT PRIMARY KEY,
 session_id TEXT NOT NULL REFERENCES content_sessions(id) ON DELETE CASCADE,
 brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
 role TEXT NOT NULL CHECK(role IN ('user','assistant')),
 content TEXT NOT NULL,
 engine TEXT,
 created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS content_messages_session ON content_messages(session_id, created_at);
CREATE TABLE IF NOT EXISTS content_session_files(
 id TEXT PRIMARY KEY,
 session_id TEXT NOT NULL REFERENCES content_sessions(id) ON DELETE CASCADE,
 brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 stored_name TEXT NOT NULL,
 mime TEXT NOT NULL,
 size INTEGER NOT NULL,
 message_id TEXT,
 source TEXT NOT NULL DEFAULT 'upload',
 created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS content_session_files_session ON content_session_files(session_id, created_at);
CREATE TABLE IF NOT EXISTS content_session_covers(
 id TEXT PRIMARY KEY,
 session_id TEXT NOT NULL REFERENCES content_sessions(id) ON DELETE CASCADE,
 brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
 preset_id TEXT NOT NULL,
 name TEXT NOT NULL,
 stored_name TEXT NOT NULL,
 mime TEXT NOT NULL,
 size INTEGER NOT NULL,
 width INTEGER NOT NULL,
 height INTEGER NOT NULL,
 source TEXT NOT NULL DEFAULT 'upload',
 created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS content_session_covers_session ON content_session_covers(session_id, created_at);`

export function ensureContentSessionModel(db: DatabaseSync) {
  const cols = db.prepare('PRAGMA table_info(content_sessions)').all() as Array<{ name: string }>
  if (!cols.some((c) => c.name === 'model')) {
    db.exec('ALTER TABLE content_sessions ADD COLUMN model TEXT')
  }
  if (!cols.some((c) => c.name === 'effort')) {
    db.exec('ALTER TABLE content_sessions ADD COLUMN effort TEXT')
  }
  const fileCols = db.prepare('PRAGMA table_info(content_session_files)').all() as Array<{
    name: string
  }>
  if (!fileCols.some((c) => c.name === 'message_id')) {
    db.exec('ALTER TABLE content_session_files ADD COLUMN message_id TEXT')
  }
  if (!fileCols.some((c) => c.name === 'source')) {
    db.exec("ALTER TABLE content_session_files ADD COLUMN source TEXT NOT NULL DEFAULT 'upload'")
  }
  db.exec(`CREATE TABLE IF NOT EXISTS content_session_covers(
 id TEXT PRIMARY KEY,
 session_id TEXT NOT NULL REFERENCES content_sessions(id) ON DELETE CASCADE,
 brand TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
 preset_id TEXT NOT NULL,
 name TEXT NOT NULL,
 stored_name TEXT NOT NULL,
 mime TEXT NOT NULL,
 size INTEGER NOT NULL,
 width INTEGER NOT NULL,
 height INTEGER NOT NULL,
 source TEXT NOT NULL DEFAULT 'upload',
 created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS content_session_covers_session ON content_session_covers(session_id, created_at);`)
}
