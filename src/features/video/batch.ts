import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { briefKey, id, operation, scope, type Context } from '../../main/runtime/core/operation'
import { requireThat } from '../../main/runtime/core/storage'
import { batchIssue } from '../../shared/video'
import { current } from './store'
import { prepareImage, pending, reviewCharacters } from './seedream'
import { connection, prepareTake, seedance } from './seedance'

const project = z.strictObject({ ...scope, id })
const request = z.strictObject({
  ...briefKey,
  configRevision: z.int().positive(),
  token: id.nullable(),
  stage: z.enum(['start', 'images', 'clips'])
})
const entries = z
  .array(z.strictObject({ image: id.nullable(), task: id.nullable() }))
  .min(1)
  .max(20)
type Project = z.output<typeof project>
const active = new Set<string>()

function read(c: Context, a: Project) {
  const row = c.db.prepare('SELECT * FROM video_batches WHERE brand=? AND project=?').get(a.brand, a.id)
  return row
    ? {
        token: String(row.token),
        revision: Number(row.revision),
        items: entries.parse(JSON.parse(String(row.items)))
      }
    : null
}
function status(c: Context, a: Project) {
  const batch = read(c, a)
  const jobs = seedance['video.tasks'].invoke(c, a)
  const asset = c.db.prepare('SELECT 1 FROM assets WHERE brand=? AND id=?')
  const rows =
    batch?.items.map(({ image, task }, shot) => {
      const job = jobs.find((j) => j.id === task && j.shot === shot)
      requireThat(!task || job, 'storage')
      return {
        image: image && asset.get(a.brand, image) ? image : null,
        job: job
          ? {
              id: job.id,
              region: job.region,
              status: job.status,
              asset: job.asset && asset.get(a.brand, job.asset) ? job.asset : null
            }
          : null
      }
    }) ?? []
  const unresolved = jobs.filter((j) => ['unknown', 'queued', 'running'].includes(j.status))
  return {
    token: batch?.token ?? null,
    revision: batch?.revision ?? 0,
    rows,
    pending: pending(c, a),
    busy: active.has(a.id),
    blocked: unresolved.map((j) => j.shot)
  }
}

// Called inside the same transaction as the image save or remote task reservation.
function checkpoint(
  c: Context,
  a: Project,
  token: string | null,
  revision: number,
  items: z.output<typeof entries>
) {
  const next = randomUUID()
  requireThat((read(c, a)?.token ?? null) === token, 'stale')
  c.db
    .prepare(
      `INSERT INTO video_batches VALUES (?,?,?,?,?) ON CONFLICT(brand,project) DO UPDATE SET
    token=excluded.token, revision=excluded.revision, items=excluded.items`
    )
    .run(a.brand, a.id, next, revision, JSON.stringify(items))
  return next
}

async function generate(c: Context, a: z.output<typeof request>) {
  const project = { brand: a.brand, id: a.id }
  const cut = current(c, a)
  const before = status(c, project)
  requireThat(!before.pending, 'image-uncertain')
  requireThat(a.token === before.token, 'stale')
  requireThat(cut.shots.length && cut.shots.every((s) => !batchIssue(s)))
  const fresh = a.stage === 'start'
  const clips = a.stage === 'clips'
  if (!fresh)
    requireThat(before.revision === a.revision && before.rows.length === cut.shots.length, 'stale')
  if (clips)
    requireThat(
      before.rows.every((r) => r.image),
      'video-image'
    )
  else requireThat(!before.blocked.length, 'duplicate')
  const items = cut.shots.map((_, i) => ({
    image: fresh ? null : before.rows[i].image,
    task: fresh ? null : (before.rows[i].job?.id ?? null)
  }))
  if (!clips) requireThat(!items.some((row) => row.task), 'stale')
  // Bind the original character images once, before the batch review. Each POST checks them again.
  const characters = clips ? undefined : reviewCharacters(c, a.brand, cut)
  type Take = ReturnType<typeof prepareTake>
  const plans = items.flatMap<{ shot: number; approval: Take['approval']; take: Take | null }>(
    ({ image, task }, shot) => {
      if (clips) {
        const job = before.rows[shot].job
        requireThat(job?.status !== 'unknown', 'duplicate')
        if (task && job?.status !== 'failed') return []
        const take = prepareTake(c, { ...a, shot }, image!)
        return [{ shot, approval: take.approval, take }]
      }
      if (image) return []
      return [{ shot, approval: prepareImage(c, { ...a, shot }, characters).approval, take: null }]
    }
  )
  requireThat(plans.length, 'duplicate')
  const first = plans[0].approval
  requireThat(
    await c.ports.approve({
      purpose: 'video-batch',
      target: '',
      engine: first.engine,
      model: first.model,
      destination: first.destination,
      description: cut.title,
      characters: first.characters,
      batch: plans.map(({ shot, approval }) => ({
        shot,
        description: approval.description,
        image: approval.images?.[0]
      }))
    }),
    'canceled'
  )
  let { revision, token } = a
  for (const { shot, approval, take } of plans) {
    c.signal.throwIfAborted()
    current(c, { ...a, revision })
    requireThat(
      connection(c, a.brand).revision === a.configRevision && (read(c, a)?.token ?? null) === token,
      'stale'
    )
    if (take) {
      const job = await take.submit((key) => {
        items[shot].task = key
        token = checkpoint(c, project, token, revision, items)
      })
      if (job.status === 'unknown') break
    } else {
      // Earlier images may have advanced the revision. Bind each new plan to the reviewed prompt.
      const plan = prepareImage(c, { ...a, shot, revision }, characters)
      requireThat(plan.approval.description === approval.description, 'stale')
      let recorded = false
      await plan.submit((asset, next) => {
        items[shot].image = asset
        revision = next
        token = checkpoint(c, project, token, revision, items)
        recorded = true
      })
      requireThat(recorded, 'stale')
    }
  }
  return token
}

export const batch = {
  'video.batchStatus': operation(project, status),
  'video.batch': operation(
    request,
    async (c, a) => {
      requireThat(!active.has(a.id), 'duplicate')
      active.add(a.id)
      try {
        return await generate(c, a)
      } finally {
        active.delete(a.id)
      }
    },
    { timeoutMs: 60 * 60 * 1000 }
  )
}
