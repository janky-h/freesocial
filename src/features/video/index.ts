import { randomUUID } from 'node:crypto'
import { mkdtemp, writeFile, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { scope, id, briefKey, operation, type Context } from '../../main/runtime/core/operation'
import { requireThat, transaction } from '../../main/runtime/core/storage'
import { cutLength, subtitles } from '../../shared/video'
import { encode, videoTools } from './encode'
import { cutSchema, planVideo } from './storyboard'
import { current, putVideo, save } from './store'
import { batch } from './batch'
import { seedream } from './seedream'
import { seedance } from './seedance'

type Run = { brand: string; runId: string; stop: AbortController; completed: number }
const runs = new WeakMap<Context['db'], Run>()
function runFor(c: Context, brand: string, runId: string) {
  const job = runs.get(c.db)
  return job?.brand === brand && job.runId === runId ? job : null
}
const request = z.strictObject({ ...scope, runId: id })
export const video = {
  ...seedance,
  ...seedream,
  ...batch,
  'video.plan': planVideo,
  'video.save': operation(
    z.strictObject({ ...scope, id, revision: z.int().nonnegative(), cut: cutSchema }),
    save
  ),
  'video.list': operation(z.strictObject(scope), (c, { brand }) => {
    const projects = c.db
      .prepare('SELECT * FROM video_projects WHERE brand=? ORDER BY updated DESC')
      .all(brand)
    return {
      available: !!videoTools(),
      projects: projects.map((row) => ({
        brand,
        id: String(row.id),
        revision: Number(row.revision),
        updated: Number(row.updated),
        cut: cutSchema.parse(JSON.parse(String(row.cut))),
        renders: c.db
          .prepare(
            `SELECT asset,revision,created,json_extract(cut,'$.title') title,json_extract(cut,'$.script') script FROM video_renders WHERE brand=? AND project=? ORDER BY created DESC`
          )
          .all(brand, String(row.id))
          .map((r) => ({
            asset: String(r.asset),
            revision: Number(r.revision),
            created: Number(r.created),
            title: String(r.title),
            script: String(r.script)
          }))
      }))
    }
  }),
  'video.progress': operation(request, (c, a) => runFor(c, a.brand, a.runId)?.completed ?? null),
  'video.stop': operation(request, (c, a) => {
    const run = runFor(c, a.brand, a.runId)
    run?.stop.abort()
    return !!run
  }),
  'video.render': operation(
    z.strictObject({ ...briefKey, runId: id, layers: z.array(z.instanceof(Uint8Array)).min(1).max(20) }),
    async (c, a) => {
      const cut = current(c, a)
      requireThat(
        cut.shots.length === a.layers.length &&
          cut.shots.every((s) => s.takes.length || s.caption.trim())
      )
      requireThat(!runs.has(c.db), 'duplicate')
      const run = { brand: a.brand, runId: a.runId, stop: new AbortController(), completed: 0 }
      runs.set(c.db, run)
      const signal = AbortSignal.any([c.signal, run.stop.signal])
      try {
        const bytes = await encode(
          cut,
          a.layers,
          (asset) => {
            current(c, a)
            const r = c.db
              .prepare('SELECT mime,bytes FROM assets WHERE brand=? AND id=?')
              .get(a.brand, asset)
            requireThat(r, 'forbidden')
            return { mime: String(r.mime), bytes: r.bytes as Uint8Array }
          },
          signal,
          (n) => {
            run.completed = n
          }
        )
        signal.throwIfAborted()
        const asset = transaction(c.db, () => {
          current(c, a)
          const key = putVideo(
            c,
            a.brand,
            bytes,
            cut.shape,
            cutLength(cut.shots) / 1000,
            'cut',
            'video-r' + a.revision
          )
          c.db
            .prepare('INSERT INTO video_renders VALUES(?,?,?,?,?,?)')
            .run(a.brand, a.id, a.revision, key, JSON.stringify(cut), Date.now())
          return key
        })
        c.changed()
        return asset
      } finally {
        runs.delete(c.db)
      }
    }
  ),
  'video.export': operation(z.strictObject({ ...scope, asset: id }), async (c, { brand, asset }) => {
    const lookup = () =>
      c.db.prepare('SELECT cut,revision FROM video_renders WHERE brand=? AND asset=?').get(brand, asset)
    requireThat(lookup(), 'forbidden')
    const folder = await c.ports.selectFolder()
    if (!folder) return null
    const saved = lookup()
    requireThat(c.active === brand && saved, 'stale')
    const cut = cutSchema.parse(JSON.parse(String(saved.cut)))
    const name = 'Video-r' + saved.revision + '-' + randomUUID().slice(0, 8)
    const dir = await mkdtemp(join(folder, '.video-'))
    async function write(file: string, bytes: Uint8Array) {
      const path = join(dir, file)
      await writeFile(path, bytes, { mode: 0o600, flag: 'wx' })
      requireThat((await readFile(path)).equals(bytes), 'storage')
    }
    try {
      const row = c.db.prepare('SELECT bytes FROM assets WHERE brand=? AND id=?').get(brand, asset)
      requireThat(row, 'stale')
      await write('video.mp4', row.bytes as Uint8Array)
      const captions = subtitles(cut.shots)
      if (captions) await write('captions.srt', Buffer.from(captions))
      c.signal.throwIfAborted()
      requireThat(c.active === brand && lookup(), 'stale')
      await rename(dir, join(folder, name))
      return name
    } catch (error) {
      await rm(dir, { recursive: true, force: true })
      throw error
    }
  })
}
