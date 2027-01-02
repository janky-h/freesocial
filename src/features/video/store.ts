import { imageTypes } from '../../shared/video'
import { randomUUID } from 'node:crypto'
import type { Context } from '../../main/runtime/core/operation'
import { requireThat, transaction } from '../../main/runtime/core/storage'
import { cutSchema, type Cut } from './storyboard'

type Ref = { brand: string; id: string; revision: number }
export function current(c: Context, a: Ref) {
  requireThat(c.active === a.brand, 'forbidden')
  const row = c.db
    .prepare('SELECT revision,cut FROM video_projects WHERE brand=? AND id=?')
    .get(a.brand, a.id)
  requireThat(row && row.revision === a.revision, 'stale')
  return cutSchema.parse(JSON.parse(String(row.cut)))
}
// The caller owns the transaction so a generated image and its reference commit together.
export function writeCut(c: Context, a: Ref & { cut: Cut }) {
  const { brand, id, revision, cut } = a
  const updated = Date.now()
  if (!revision) {
    requireThat(
      c.db
        .prepare('INSERT OR IGNORE INTO video_projects VALUES(?,?,1,?,?)')
        .run(brand, id, JSON.stringify(cut), updated).changes,
      'stale'
    )
  } else {
    requireThat(
      c.db
        .prepare(
          'UPDATE video_projects SET revision=revision+1,cut=?,updated=? WHERE brand=? AND id=? AND revision=?'
        )
        .run(JSON.stringify(cut), updated, brand, id, revision).changes,
      'stale'
    )
    c.db.prepare('DELETE FROM video_sources WHERE brand=? AND project=?').run(brand, id)
  }
  const references = new Set([
    ...(cut.characterReferences ?? []),
    ...cut.shots.flatMap((s) => s.references ?? [])
  ])
  for (const asset of new Set([...references, ...cut.shots.flatMap((s) => s.takes)])) {
    const row = c.db.prepare('SELECT mime FROM assets WHERE brand=? AND id=?').get(brand, asset)
    requireThat(row, 'forbidden')
    if (references.has(asset)) requireThat(imageTypes.includes(String(row.mime)), 'video-image')
    c.db.prepare('INSERT INTO video_sources VALUES(?,?,?)').run(brand, id, asset)
  }
  const ref = { brand, id, revision: revision + 1 }
  return { ...ref, updated, cut: current(c, ref) }
}
export function save(c: Context, a: Ref & { cut: Cut }) {
  const result = transaction(c.db, () => writeCut(c, a))
  c.changed()
  return result
}
export function putVideo(
  c: Context,
  brand: string,
  bytes: Buffer,
  shape: string,
  seconds: number,
  kind: 'take' | 'cut',
  label: string
) {
  const id = randomUUID()
  const name = label + '-' + id.slice(0, 8) + '.mp4'
  c.db.prepare('INSERT INTO assets VALUES(?,?,?,?,?)').run(id, brand, name, 'video/mp4', bytes)
  c.db
    .prepare(
      `INSERT INTO asset_metadata(brand,asset_id,tags_json,aspect_ratio,duration_sec,packager_kind,created_at) VALUES (?,?,?,?,?,?,?)`
    )
    .run(brand, id, JSON.stringify([kind]), shape, seconds, 'video-' + kind, Date.now())
  const row = c.db.prepare('SELECT bytes FROM assets WHERE brand=? AND id=?').get(brand, id)
  requireThat(row && bytes.equals(row.bytes as Uint8Array), 'storage')
  return id
}
