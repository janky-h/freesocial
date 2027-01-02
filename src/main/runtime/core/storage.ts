import { chmodSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { ensurePilotSchema } from '../../../features/operations/pilot'
import { upgradeProfiles } from '../../../features/providers/schema'
import { agentInventorySchema } from '../../../features/setup/schema'
import {
  upgrade,
  applyUpgradeV5,
  ensureDeliveryProgress,
  ensureDailyHistory,
  accountSessionSchema,
  platformTrendSchema
} from '../../../features/social/schema'
import { contentSchema, ensureContentSessionModel } from '../../../features/content/schema'
import { ensureOperationsSchema } from '../../../features/operations/schema'
import { DatabaseSync } from 'node:sqlite'
import type { Code } from '../../../shared/types'
export class Issue extends Error {
  constructor(readonly code: Code) {
    super(code)
  }
}
export function requireThat(condition: unknown, code: Code = 'invalid'): asserts condition {
  if (!condition) throw new Issue(code)
}
export function transaction<T>(db: DatabaseSync, fn: () => T) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
export function openDb(file: string) {
  const db = new DatabaseSync(file)
  db.exec(
    'PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;'
  )
  const v = db.prepare('PRAGMA user_version').get()!.user_version
  requireThat(v === 0 || v === 1 || v === 2 || v === 3 || v === 4 || v === 5 || v === 6, 'unsupported')
  if (v === 5 && file !== ':memory:') {
    const backup = file + '.before-v6-' + randomUUID()
    db.prepare('VACUUM INTO ?').run(backup)
    chmodSync(backup, 0o600)
  }
  if (v === 0)
    transaction(db, () =>
      db.exec(`
 CREATE TABLE settings (name TEXT PRIMARY KEY,value TEXT NOT NULL) STRICT;
 CREATE TABLE brands (id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE COLLATE NOCASE) STRICT;
 CREATE TABLE accounts(id TEXT PRIMARY KEY,brand TEXT NOT NULL REFERENCES brands,platform TEXT NOT NULL,label TEXT NOT NULL,handle TEXT NOT NULL,canonical TEXT NOT NULL,UNIQUE(brand,platform,canonical), UNIQUE(brand,id)) STRICT;
 CREATE TABLE assets(id TEXT PRIMARY KEY,brand TEXT NOT NULL REFERENCES brands,name TEXT NOT NULL,mime TEXT NOT NULL,bytes BLOB NOT NULL, UNIQUE(brand,id)) STRICT;
 CREATE TABLE documents(id TEXT PRIMARY KEY,brand TEXT NOT NULL REFERENCES brands,source TEXT,account TEXT,UNIQUE(brand,id),UNIQUE(brand,source,account),
 FOREIGN KEY(brand,account) REFERENCES accounts(brand,id),FOREIGN KEY(brand,source) REFERENCES documents(brand,id)) STRICT;
 CREATE TABLE revisions(brand TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),title TEXT NOT NULL,body TEXT NOT NULL,updated INTEGER NOT NULL,attachments TEXT NOT NULL,reminder INTEGER,PRIMARY KEY(brand,id,revision),FOREIGN KEY(brand,id) REFERENCES documents(brand,id)) STRICT;
 CREATE TABLE profiles(id TEXT PRIMARY KEY,brand TEXT NOT NULL REFERENCES brands,provider TEXT NOT NULL,region TEXT NOT NULL,model TEXT NOT NULL,baseUrl TEXT NOT NULL,protocol TEXT NOT NULL, UNIQUE(brand,baseUrl,model)) STRICT;
 PRAGMA user_version=1;`)
    )
  if (v === 0 || v === 1)
    transaction(db, () =>
      db.exec(`
 CREATE TABLE work_links(brand TEXT NOT NULL,id TEXT NOT NULL,instance TEXT NOT NULL,accountId TEXT NOT NULL,appId TEXT NOT NULL,local TEXT NOT NULL,base TEXT NOT NULL,pending TEXT,requested TEXT,
 PRIMARY KEY(brand,id),UNIQUE(brand,instance,appId,accountId),FOREIGN KEY(brand,id) REFERENCES accounts(brand,id)) STRICT;
 PRAGMA user_version=2;`)
    )
  if (v === 0 || v === 1 || v === 2) transaction(db, () => db.exec(upgrade))
  if (v === 0 || v === 1 || v === 2 || v === 3) transaction(db, () => db.exec(upgradeProfiles))
  if (Number(v) < 5) transaction(db, () => applyUpgradeV5(db))
  ensureDeliveryProgress(db)
  db.exec(accountSessionSchema)
  db.exec(platformTrendSchema)
  transaction(db, () => ensureDailyHistory(db))
  db.exec(agentInventorySchema)
  db.exec(contentSchema)
  ensureContentSessionModel(db)
  ensureOperationsSchema(db)
  transaction(db, () => ensurePilotSchema(db))
  return db
}
export function pref(db: DatabaseSync, k: string) {
  return db.prepare('SELECT value FROM settings WHERE name=?').get(k)?.value as string | undefined
}
export function setPref(db: DatabaseSync, k: string, v: string) {
  db.prepare(
    'INSERT INTO settings VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value'
  ).run(k, v)
}
