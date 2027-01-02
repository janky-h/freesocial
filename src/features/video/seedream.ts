import type { Approval } from '../social/ports'
import { randomUUID } from 'node:crypto'
import { imageInputs, reviewImages } from './references'
import type { Cut } from './storyboard'
import { imageSize } from 'image-size'
import { z } from 'zod'
import { id, operation, scope, type Context } from '../../main/runtime/core/operation'
import { Issue, requireThat, transaction } from '../../main/runtime/core/storage'
import {
  maxImageBytes,
  maxRequestBytes,
  maxReferences,
  referenceSizes,
  seedanceRegions,
  type VideoRegion
} from '../../shared/video'
import { client, connection, generationInput } from './seedance'
import { current, writeCut } from './store'

const active = new Set<string>()
const project = z.strictObject({ ...scope, id })
export function pending(c: Context, a: z.output<typeof project>) {
  const row = c.db
    .prepare('SELECT * FROM video_image_requests WHERE brand=? AND project=?')
    .get(a.brand, a.id)
  return row
    ? {
        request: String(row.id),
        running: active.has(String(row.id)),
        shot: Number(row.shot),
        revision: Number(row.revision),
        region: row.region as VideoRegion,
        created: Number(row.created)
      }
    : null
}
function clear(c: Context, brand: string, project: string, request: string) {
  requireThat(
    c.db
      .prepare('DELETE FROM video_image_requests WHERE brand=? AND project=? AND id=?')
      .run(brand, project, request).changes,
    'stale'
  )
}
const response = z.object({
  model: z.string(),
  data: z.tuple([
    z.object({ b64_json: z.string().min(1), size: z.string().optional(), error: z.never().optional() })
  ]),
  error: z.never().optional()
})
function verify(
  raw: unknown,
  model: string,
  size: string,
  decode: NonNullable<Context['ports']['decodeImage']>
) {
  const reply = response.parse(raw)
  const [result] = reply.data
  requireThat(reply.model === model && (result.size === undefined || result.size === size))
  const bytes = Buffer.from(result.b64_json, 'base64')
  requireThat(bytes.length < maxImageBytes && bytes.toString('base64') === result.b64_json)
  const { width, height, type } = imageSize(bytes)
  requireThat((type === 'jpg' || type === 'png') && width + 'x' + height === size)
  const decoded = decode(bytes)
  requireThat(decoded.width === width && decoded.height === height)
  return { bytes, extension: type, mime: type === 'jpg' ? 'image/jpeg' : 'image/png' }
}

export function reviewCharacters(c: Context, brand: string, cut: Cut) {
  return reviewImages(c.db, brand, { references: cut.characterReferences }, 'character')
}

function characterPrompt(text: string) {
  const guidance = /\p{Script=Han}/u.test(text)
    ? '以参考图为角色设定，保持人物的面部特征、发型、服装和标志性细节一致。动作、姿态和场景以镜头描述为准。'
    : 'Use the reference images for character identity. Keep facial features, hair, clothing and distinctive details consistent. Follow the shot description for action, pose and setting.'
  return text + '\n\n' + guidance
}

export function prepareImage(
  c: Context,
  a: z.output<typeof generationInput>,
  shared?: ReturnType<typeof reviewCharacters>
) {
  const { brand } = a
  const decode = c.ports.decodeImage
  requireThat(decode, 'unsupported')
  const config = connection(c, brand)
  requireThat(config.slot && config.revision === a.configRevision, 'stale')
  const { host, imageModel: model } = seedanceRegions[config.region]
  function check() {
    c.signal.throwIfAborted()
    const cut = current(c, a)
    requireThat(connection(c, brand).revision === config.revision, 'stale')
    requireThat(!pending(c, a), 'duplicate')
    return cut
  }
  const cut = check()
  const shot = cut.shots[a.shot]
  requireThat(shot)
  const text = (shot.imagePrompt ?? shot.direction).trim()
  requireThat(text)
  const reviewed = shared ?? reviewCharacters(c, brand, cut)
  const prompt = reviewed.length ? characterPrompt(text) : text
  const size = referenceSizes[cut.shape]
  const refs = shot.references ?? []
  const attach = refs.length < (shot.referenceMode === 'frames' ? 2 : maxReferences)
  const zh = c.locale === 'zh-CN'

  const approval: Approval = {
    purpose: 'video-image',
    characters: reviewed.map(({ digest, ...image }) => image),
    target: '',
    engine: model,
    model: { provider: 'seedream', model },
    destination: host,
    description:
      prompt +
      '\n\n' +
      size +
      (zh ? ' · 含水印' : ' · Watermark on') +
      '\n' +
      (attach
        ? (zh ? '添加到镜头 ' : 'Add to shot ') + (a.shot + 1)
        : zh
          ? '参考图已满，仅保存到素材库'
          : 'References full · Save to Assets only')
  }
  const submit = async (checkpoint?: (asset: string, revision: number) => void) => {
    const approved = check()
    const originals = imageInputs(
      c.db,
      brand,
      { references: approved.characterReferences },
      reviewed,
      'character'
    ).map((input) => input.image_url.url)
    const request = randomUUID()
    const image = JSON.stringify({
      model,
      prompt,
      ...(originals.length ? { image: originals.length === 1 ? originals[0] : originals } : {}),
      size,
      sequential_image_generation: 'disabled',
      response_format: 'b64_json',
      stream: false,
      watermark: true
    })
    requireThat(Buffer.byteLength(image) <= maxRequestBytes, 'video-image-size')
    const api = client(c, brand, config)
    transaction(c.db, () => {
      check()
      c.db
        .prepare('INSERT INTO video_image_requests VALUES(?,?,?,?,?,?,?)')
        .run(request, brand, a.id, a.revision, a.shot, config.region, Date.now())
    })
    active.add(request)
    try {
      const raw = await api.request({ image })
      c.signal.throwIfAborted()
      const { bytes, extension, mime } = verify(raw, model, size, decode)
      const asset = randomUUID()
      const name = 'shot-' + (a.shot + 1) + '-reference-' + asset.slice(0, 8) + '.' + extension
      const saved = transaction(c.db, () => {
        c.db.prepare('INSERT INTO assets VALUES(?,?,?,?,?)').run(asset, brand, name, mime, bytes)
        c.db
          .prepare(
            'INSERT INTO asset_metadata(brand,asset_id,tags_json,aspect_ratio,packager_kind,created_at) VALUES (?,?,?,?,?,?)'
          )
          .run(brand, asset, JSON.stringify(['reference']), cut.shape, 'video-reference', Date.now())
        const row = c.db.prepare('SELECT bytes FROM assets WHERE brand=? AND id=?').get(brand, asset)
        requireThat(row && bytes.equals(row.bytes as Uint8Array), 'storage')
        clear(c, brand, a.id, request)
        // Keep a paid result in its original library even if another edit moved the shot.
        if (
          c.active !== brand ||
          !c.db
            .prepare('SELECT 1 FROM video_projects WHERE brand=? AND id=? AND revision=?')
            .get(brand, a.id, a.revision)
        )
          return null
        if (!attach) {
          checkpoint?.(asset, a.revision)
          return null
        }
        shot.references = [...refs, asset]
        shot.referenceMode ??= 'reference'
        const next = writeCut(c, { ...a, cut })
        checkpoint?.(asset, next.revision)
        return next
      })
      requireThat(c.active === brand, 'forbidden')
      return { asset, name, saved }
    } catch (e) {
      if (e instanceof Issue && e.code === 'video-access') {
        clear(c, brand, a.id, request)
        throw e
      }
      if (e instanceof Issue && e.code === 'forbidden') throw e
      throw new Issue('image-uncertain')
    } finally {
      active.delete(request)
      c.changed()
    }
  }
  return { approval, submit }
}

export const seedream = {
  'video.imagePending': operation(project, pending),
  'video.imageReviewed': operation(project.extend({ request: id, checked: z.literal(true) }), (c, a) => {
    requireThat(!active.has(a.request), 'duplicate')
    clear(c, a.brand, a.id, a.request)
    c.changed()
    return true
  }),
  'video.generateImage': operation(
    generationInput,
    async (c, a) => {
      const plan = prepareImage(c, a)
      requireThat(await c.ports.approve(plan.approval), 'canceled')
      return plan.submit()
    },
    { timeoutMs: 180000 }
  )
}
