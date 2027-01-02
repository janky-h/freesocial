import type { Approval } from '../social/ports'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { operation, id, scope, briefKey, type Context } from '../../main/runtime/core/operation'
import { Issue, requireThat, transaction } from '../../main/runtime/core/storage'
import { reviewImages, imageInputs } from './references'
import {
  seedanceRegions,
  maxImageBytes,
  maxRequestBytes,
  type ReferenceImage,
  type VideoRegion
} from '../../shared/video'
import { current, putVideo } from './store'

const region = z.enum(['beijing', 'singapore'])
type Connection = { region: VideoRegion; revision: number; slot: string | null }
export function connection(c: Context, brand: string): Connection {
  return (
    (c.db.prepare('SELECT region,revision,slot FROM video_connections WHERE brand=?').get(brand) as
      Connection | undefined) ?? { region: 'beijing', revision: 0, slot: null }
  )
}
function settings(c: Context, brand: string) {
  const { region, revision, slot } = connection(c, brand)
  return { region, revision, configured: !!slot }
}
const keyInput = z.strictObject({
  ...scope,
  region,
  revision: z.int().nonnegative(),
  key: z
    .string()
    .trim()
    .regex(/^[!-~]{1,4096}$/)
    .nullable()
})
function configure(c: Context, a: z.output<typeof keyInput>) {
  const old = connection(c, a.brand)
  requireThat(old.revision === a.revision, 'stale')
  const slot = a.key ? randomUUID() : null
  if (slot && a.key) c.ports.saveSecret(slot, a.key)
  try {
    transaction(c.db, () => {
      requireThat(connection(c, a.brand).revision === a.revision, 'stale')
      c.db
        .prepare(
          `INSERT INTO video_connections VALUES(?,?,?,?) ON CONFLICT(brand) DO UPDATE SET
        revision=excluded.revision,region=excluded.region,slot=excluded.slot`
        )
        .run(a.brand, a.revision + 1, a.region, slot)
    })
  } catch (e) {
    if (slot) c.ports.deleteSecret(slot)
    throw e
  }
  let cleanupPending = false
  if (old.slot)
    try {
      c.ports.deleteSecret(old.slot)
    } catch {
      cleanupPending = true
    }
  c.changed()
  return { ...settings(c, a.brand), cleanupPending }
}

const remoteId = z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/)
const statusReply = z.object({
  id: remoteId,
  model: z.string(),
  status: z.enum(['queued', 'running', 'succeeded', 'expired', 'cancelled', 'canceled', 'failed']),
  content: z.object({ video_url: z.string().max(8192).optional() }).nullish()
})
type Task = {
  id: string
  brand: string
  project: string
  revision: number
  shot: number
  region: VideoRegion
  prompt: string
  shape: string
  seconds: number
  status: 'unknown' | 'queued' | 'running' | 'failed' | 'saved'
  remote: string | null
  asset: string | null
  created: number
}
const taskQuery = 'SELECT t.*, i.images FROM video_tasks t LEFT JOIN video_task_inputs i ON i.task=t.id'
function readTask(row: Record<string, unknown>) {
  return {
    ...(row as Task),
    images: (row.images ? JSON.parse(String(row.images)) : []) as ReferenceImage[]
  }
}
function task(c: Context, brand: string, key: string) {
  const row = c.db.prepare(taskQuery + ' WHERE t.brand=? AND t.id=?').get(brand, key)
  requireThat(row, 'forbidden')
  return readTask(row)
}
async function bytes(response: Response, max: number) {
  const reader = response.body?.getReader()
  requireThat(reader, 'video-response')
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      requireThat(size <= max, 'size')
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  return Buffer.concat(chunks)
}
export function client(c: Context, brand: string, config: Connection) {
  const { slot, region, revision } = config
  requireThat(slot, 'video-access')
  const target = seedanceRegions[region]
  const check = () => {
    c.signal.throwIfAborted()
    requireThat(c.active === brand && connection(c, brand).revision === revision, 'stale')
  }
  check()
  const token = c.ports.readSecret(slot)
  requireThat(token, 'vault')
  return {
    check,
    target,
    async request(input: { image: string } | { take: string } | { remote: string }) {
      const image = 'image' in input
      const body = image ? input.image : 'take' in input ? input.take : undefined
      const remote = 'remote' in input ? input.remote : undefined
      const limit = image ? 4 * Math.ceil(maxImageBytes / 3) + 100_000 : 256 * 1024
      check()
      try {
        const response = await fetch(
          'https://' +
            target.host +
            (image
              ? '/api/v3/images/generations'
              : '/api/v3/contents/generations/tasks' + (remote ? '/' + remoteId.parse(remote) : '')),
          {
            method: body ? 'POST' : 'GET',
            signal: AbortSignal.any([c.signal, AbortSignal.timeout(image ? 180000 : 90000)]),
            redirect: 'error',
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            body
          }
        )
        if (!response.ok) {
          await response.body?.cancel()
          throw new Issue(
            [400, 401, 403, 422, 429].includes(response.status) ? 'video-access' : 'video-response'
          )
        }
        return JSON.parse((await bytes(response, limit)).toString()) as unknown
      } catch (e) {
        if (e instanceof Issue) throw e
        c.signal.throwIfAborted()
        throw new Issue('video-response')
      }
    }
  }
}

async function download(raw: string, storage: string, signal: AbortSignal) {
  try {
    const url = new URL(raw)
    requireThat(
      url.protocol === 'https:' &&
        !url.port &&
        !url.username &&
        !url.password &&
        url.hostname.endsWith('.' + storage) &&
        /^ark-(content-generation|acg)-[a-z0-9-]+\./.test(url.hostname),
      'video-response'
    )
    const response = await fetch(url, { signal, redirect: 'error', credentials: 'omit' })
    requireThat(response.status === 200, 'video-response')
    const data = await bytes(response, 48 * 1024 ** 2)
    // Require complete top-level MP4 boxes including movie metadata and media payload.
    let offset = 0,
      movie = false,
      media = false
    requireThat(data.toString('ascii', 4, 8) === 'ftyp', 'video-response')
    while (offset + 8 <= data.length) {
      const size = data.readUInt32BE(offset)
      const tag = data.toString('ascii', offset + 4, offset + 8)
      requireThat(size >= 8 && offset + size <= data.length, 'video-response')
      if (tag === 'moov' && data.subarray(offset, offset + size).includes('vide')) movie = true
      if (tag === 'mdat' && size > 8) media = true
      offset += size
    }
    requireThat(offset === data.length && movie && media, 'video-response')
    return data
  } catch (e) {
    if (e instanceof Issue) throw e
    signal.throwIfAborted()
    throw new Issue('video-response')
  }
}
export const generationInput = z.strictObject({
  ...briefKey,
  shot: z.int().min(0).max(19),
  configRevision: z.int().positive()
})
export function prepareTake(c: Context, a: z.output<typeof generationInput>, reference?: string) {
  const { brand } = a
  const config = connection(c, brand)
  requireThat(config.slot && config.revision === a.configRevision, 'stale')
  const { host, model } = seedanceRegions[config.region]
  function check() {
    c.signal.throwIfAborted()
    const cut = current(c, a)
    requireThat(connection(c, brand).revision === config.revision, 'stale')
    requireThat(
      !c.db
        .prepare(
          "SELECT 1 FROM video_tasks WHERE brand=? AND project=? AND shot=? AND status IN ('unknown','queued','running')"
        )
        .get(brand, a.id, a.shot),
      'duplicate'
    )
    return cut
  }
  const cut = check()
  const shot = cut.shots[a.shot]
  requireThat(
    shot?.direction.trim() && shot.durationMs <= 15000 && !/(?:^|\s)--[a-z]/i.test(shot.direction)
  )
  const source = (value: typeof shot) =>
    reference ? { ...value, references: [reference], referenceMode: 'reference' as const } : value
  const reviewed = reviewImages(c.db, brand, source(shot))
  const images = reviewed.map(({ digest, ...image }) => image)
  const seconds = Math.max(4, Math.ceil(shot.durationMs / 1000))
  const description =
    shot.direction +
    '\n\n' +
    cut.shape +
    ' · 720p · ' +
    seconds +
    ' s · ' +
    (c.locale === 'zh-CN' ? '含声音和水印' : 'Audio and watermark on')

  const approval: Approval = {
    purpose: 'video-take',
    images,
    target: '',
    engine: model,
    model: { provider: 'seedance', model },
    destination: host,
    description
  }
  async function submit(checkpoint?: (key: string) => void) {
    const approved = check().shots[a.shot]
    const content = [
      { type: 'text', text: shot.direction },
      ...imageInputs(c.db, brand, source(approved), reviewed)
    ]
    const body = JSON.stringify({
      model,
      content,
      ratio: cut.shape,
      duration: seconds,
      resolution: '720p',
      generate_audio: true,
      watermark: true
    })
    requireThat(Buffer.byteLength(body) <= maxRequestBytes, 'video-image-size')
    const api = client(c, brand, config)
    const key = randomUUID()
    transaction(c.db, () => {
      check()
      c.db
        .prepare(`INSERT INTO video_tasks VALUES(?,?,?,?,?,?,?,?,?,'unknown',NULL,NULL,?)`)
        .run(
          key,
          brand,
          a.id,
          a.revision,
          a.shot,
          config.region,
          shot.direction,
          cut.shape,
          seconds,
          Date.now()
        )
      checkpoint?.(key)
      if (images.length)
        c.db
          .prepare('INSERT INTO video_task_inputs(task,images) VALUES(?,?)')
          .run(key, JSON.stringify(images))
    })
    // The intent is durable before the only POST. A lost response never triggers a replay.
    try {
      const reply = z.object({ id: remoteId }).parse(await api.request({ take: body }))
      c.db
        .prepare("UPDATE video_tasks SET remote=?,status='queued' WHERE brand=? AND id=?")
        .run(reply.id, brand, key)
    } catch (e) {
      if (e instanceof Issue && e.code === 'video-access') {
        c.db.prepare("UPDATE video_tasks SET status='failed' WHERE brand=? AND id=?").run(brand, key)
        throw e
      }
      // Unconfirmed dispatch remains locked, including after a restart.
    } finally {
      c.changed()
    }
    requireThat(c.active === brand, 'forbidden')
    return task(c, brand, key)
  }
  return { approval, submit }
}

export const seedance = {
  'video.settings': operation(z.strictObject(scope), (c, a) => settings(c, a.brand)),
  'video.key': operation(keyInput, configure),
  'video.tasks': operation(z.strictObject({ ...scope, id }), (c, a) =>
    c.db
      .prepare(taskQuery + ' WHERE t.brand=? AND t.project=? ORDER BY t.created DESC')
      .all(a.brand, a.id)
      .map(readTask)
  ),
  'video.generate': operation(
    generationInput,
    async (c, a) => {
      const plan = prepareTake(c, a)
      requireThat(await c.ports.approve(plan.approval), 'canceled')
      return plan.submit()
    },
    { timeoutMs: 90000 }
  ),
  'video.check': operation(
    z.strictObject({ ...scope, id }),
    async (c, { brand, id }) => {
      const job = task(c, brand, id)
      const config = connection(c, brand)
      requireThat(config.region === job.region && config.slot, 'video-access')
      requireThat(job.remote && (job.status === 'queued' || job.status === 'running'), 'stale')
      const api = client(c, brand, config)
      const result = statusReply.safeParse(await api.request({ remote: job.remote }))
      requireThat(
        result.success && result.data.id === job.remote && result.data.model === api.target.model,
        'video-response'
      )
      api.check()
      const { status, content } = result.data
      let video: Buffer | undefined
      if (status === 'succeeded') {
        requireThat(content?.video_url, 'video-response')
        video = await download(content.video_url, api.target.storage, c.signal)
      }
      transaction(c.db, () => {
        api.check()
        requireThat(task(c, brand, id).status === job.status, 'stale')
        const asset = video
          ? putVideo(c, brand, video, job.shape, job.seconds, 'take', 'take-' + (job.shot + 1))
          : null
        const next = asset ? 'saved' : status === 'running' || status === 'queued' ? status : 'failed'
        c.db
          .prepare('UPDATE video_tasks SET status=?,asset=? WHERE brand=? AND id=?')
          .run(next, asset, brand, id)
      })
      c.changed()
      return task(c, brand, id)
    },
    { timeoutMs: 90000 }
  )
}
