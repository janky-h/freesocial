import { randomUUID, createHash } from 'node:crypto'
import { lstat, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { operation, scope, type Context } from '../../main/runtime/core/operation'
import { openDb, transaction, setPref, requireThat, Issue } from '../../main/runtime/core/storage'

// Only these columns can cross profiles. No SQL or paths come from the manifest.
const fields = {
  brands: 'id,name',
  accounts: 'id,brand,platform,label,handle,canonical',
  documents: 'id,brand,source,account',
  revisions: 'brand,id,revision,title,body,updated,attachments',
  campaigns:
    'id,brand,title,pillar,source_brief,source_revision,source_url,asset_ids_json,created_at,updated_at',
  campaign_variants:
    'id,brand,campaign_id,account_id,source_revision_at_edit,title,body,asset_ids_json,manually_edited,updated_at',
  asset_metadata:
    'brand,asset_id,tags_json,rights,aspect_ratio,duration_sec,cover_frame_ms,parent_asset_id,packager_kind,created_at'
} as const
const tables = Object.keys(fields) as (keyof typeof fields)[]
const hash = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')
const checksum = z.string().regex(/^[a-f0-9]{64}$/)
const limit = 48 * 1024 * 1024
const manifest = z.strictObject({
  version: z.literal(1),
  brand: z.uuid(),
  payload: checksum,
  counts: z.record(z.string(), z.number().int().nonnegative()),
  assets: z
    .array(
      z.strictObject({
        id: z.uuid(),
        name: z
          .string()
          .max(255)
          .regex(/^[^/\\]+$/),
        mime: z.enum([
          'image/png',
          'image/jpeg',
          'image/webp',
          'video/mp4',
          'video/quicktime',
          'video/webm'
        ]),
        size: z.number().int().min(1).max(limit),
        digest: checksum
      })
    )
    .max(5000)
})
const dataSchema = z.record(
  z.string(),
  z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()])))
)
function snapshot(db: DatabaseSync, brand: string) {
  const data: Record<string, unknown[]> = {}
  for (const table of tables) {
    const where = table === 'brands' ? 'id' : 'brand'
    data[table] = db
      .prepare('SELECT ' + fields[table] + ' FROM ' + table + ' WHERE ' + where + '=? ORDER BY rowid')
      .all(brand)
  }
  requireThat(data.brands.length === 1, 'forbidden')
  data.history = db
    .prepare(
      `SELECT w.account,w.url,s.at,s.metrics FROM samples s JOIN watches w ON w.id=s.watch WHERE w.brand=? AND w.kind='post' AND s.url=w.url AND s.source='dsphere-agent' ORDER BY s.at,s.id`
    )
    .all(brand)
  data.history.push(
    ...db
      .prepare('SELECT account,url,at,metrics FROM archived_readings WHERE brand=? ORDER BY rowid')
      .all(brand)
  )
  const payload = JSON.stringify(data)
  requireThat(Buffer.byteLength(payload) <= limit, 'size')
  const assets = db
    .prepare('SELECT id,name,mime,length(bytes) size FROM assets WHERE brand=? ORDER BY id')
    .all(brand) as { id: string; name: string; mime: string; size: number }[]
  const counts = Object.fromEntries(Object.entries(data).map(([key, rows]) => [key, rows.length]))
  const bytes = assets.reduce((n, a) => n + a.size, Buffer.byteLength(payload))
  const revision = hash(JSON.stringify([hash(payload), assets]))
  return { payload, assets, counts, bytes, revision }
}
async function read(path: string, max = limit) {
  const file = await lstat(path)
  requireThat(file.isFile() && file.size <= max, 'invalid')
  const bytes = await readFile(path)
  requireThat(bytes.length === file.size, 'invalid')
  return bytes
}
function parse(bytes: Buffer) {
  try {
    return JSON.parse(bytes.toString('utf8')) as unknown
  } catch {
    throw new Issue('invalid')
  }
}
async function restore(c: Context, dir: string, temp: string) {
  const m = manifest.parse(parse(await read(join(dir, 'manifest.json'), 2 * 1024 * 1024)))
  const payload = await read(join(dir, 'workspace.json'))
  requireThat(hash(payload) === m.payload, 'invalid')
  const data = dataSchema.parse(parse(payload))
  const expected = [...tables, 'history']
  requireThat(
    Object.keys(data).length === expected.length &&
      expected.every((key) => data[key]?.length === m.counts[key]),
    'invalid'
  )
  const db = openDb(join(temp, 'workspace.sqlite'))
  try {
    requireThat(data.brands.length === 1 && data.brands[0].id === m.brand, 'invalid')
    db.prepare('INSERT INTO brands VALUES(?,?)').run(m.brand, data.brands[0].name)
    const assets = new Set<string>()
    for (const a of m.assets) {
      c.signal.throwIfAborted()
      const bytes = await read(join(dir, a.id + '.bin'))
      requireThat(a.size === bytes.length && a.digest === hash(bytes), 'invalid')
      db.prepare('INSERT INTO assets VALUES(?,?,?,?,?)').run(a.id, m.brand, a.name, a.mime, bytes)
      assets.add(a.id)
    }
    transaction(db, () => {
      db.exec('PRAGMA defer_foreign_keys=ON')
      for (const table of tables) {
        if (table === 'brands') continue
        const columns = fields[table].split(',')
        const insert = db.prepare(
          'INSERT INTO ' +
            table +
            '(' +
            fields[table] +
            ') VALUES(' +
            columns.map(() => '?').join(',') +
            ')'
        )
        for (const row of data[table]) {
          requireThat(row.brand === m.brand && Object.keys(row).length === columns.length, 'invalid')
          if ('id' in row) z.uuid().parse(row.id)
          for (const key of ['asset_ids_json', 'attachments', 'tags_json']) {
            if (!(key in row)) continue
            const ids = z.array(z.string()).parse(parse(Buffer.from(String(row[key]))))
            if (key !== 'tags_json')
              requireThat(
                ids.every((id) => assets.has(id)),
                'invalid'
              )
          }
          insert.run(...columns.map((key) => row[key]))
        }
      }
      for (const row of data.history) {
        requireThat(
          typeof row.metrics === 'string' && typeof row.at === 'number' && typeof row.url === 'string',
          'invalid'
        )
        z.record(z.string(), z.unknown()).parse(parse(Buffer.from(row.metrics)))
        db.prepare('INSERT INTO archived_readings VALUES(?,?,?,?,?)').run(
          m.brand,
          row.account,
          row.url,
          row.at,
          row.metrics
        )
      }
      setPref(db, 'active', m.brand)
      requireThat(db.prepare('PRAGMA foreign_key_check').all().length === 0, 'invalid')
    })
    for (const key of expected) {
      const table = key === 'history' ? 'archived_readings' : key
      requireThat(db.prepare('SELECT COUNT(*) n FROM ' + table).get()?.n === m.counts[key], 'storage')
    }
    requireThat(db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok', 'storage')
  } finally {
    db.close()
  }
}
async function transfer(c: Context, brand: string, revision?: string) {
  const dir = await c.ports.selectFolder()
  if (!dir) return null
  requireThat(c.active === brand, 'stale')
  const temp = await mkdtemp(join(dir, '.freesocial-'))
  try {
    if (revision) {
      const { payload, assets, counts, revision: current } = snapshot(c.db, brand)
      requireThat(current === revision, 'stale')
      const entries = []
      for (const a of assets) {
        c.signal.throwIfAborted()
        requireThat(z.uuid().safeParse(a.id).success && c.active === brand, 'stale')
        const bytes = c.db
          .prepare('SELECT bytes FROM assets WHERE brand=? AND id=?')
          .get(brand, a.id)?.bytes
        requireThat(bytes instanceof Uint8Array, 'stale')
        await writeFile(join(temp, a.id + '.bin'), bytes, { mode: 0o600, flag: 'wx' })
        entries.push({ ...a, digest: hash(bytes) })
      }
      const m = manifest.parse({ version: 1, brand, payload: hash(payload), assets: entries, counts })
      await writeFile(join(temp, 'workspace.json'), payload, { mode: 0o600, flag: 'wx' })
      await writeFile(join(temp, 'manifest.json'), JSON.stringify(m), { mode: 0o600, flag: 'wx' })
      requireThat(snapshot(c.db, brand).revision === revision, 'stale')
    } else await restore(c, dir, temp)
    c.signal.throwIfAborted()
    requireThat(c.active === brand, 'stale')
    const path = join(dir, (revision ? 'FreeSocial-copy-' : 'FreeSocial-profile-') + randomUUID())
    await rename(temp, path)
    return path
  } catch (error) {
    await rm(temp, { force: true, recursive: true })
    throw error
  }
}
export const portable = {
  'workspace.copyPreview': operation(z.strictObject(scope), (c, a) => {
    const { assets, counts, bytes, revision } = snapshot(c.db, a.brand)
    return { counts, bytes, revision, assets: assets.length }
  }),
  'workspace.copy': operation(z.strictObject({ ...scope, revision: checksum }), (c, a) =>
    transfer(c, a.brand, a.revision)
  ),
  'workspace.restore': operation(z.strictObject(scope), (c, a) => transfer(c, a.brand)),
  'workspace.archive': operation(
    z.strictObject(scope),
    (c, a) =>
      c.db
        .prepare(
          'SELECT account,url,at,metrics FROM archived_readings WHERE brand=? ORDER BY at DESC LIMIT 100'
        )
        .all(a.brand) as { account: string; url: string; at: number; metrics: string }[]
  )
}
