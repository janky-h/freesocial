import { randomUUID } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { z } from 'zod'
import { operation, scope, id } from '../../main/runtime/core/operation'
import { requireThat, transaction } from '../../main/runtime/core/storage'

export type WorkspaceAssetItem = {
  id: string
  name: string
  mime: string
  size: number
  tags: string[]
  rights: string
  aspectRatio: string
  durationSec: number | null
  coverFrameMs: number | null
  parentAssetId: string
  packagerKind: string
  createdAt: number
  usageCount: number
  usedBy: Array<{ kind: 'draft' | 'campaign' | 'variant' | 'video'; id: string; title: string }>
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback
  try {
    const parsed = JSON.parse(String(raw))
    if (parsed === null || parsed === undefined) return fallback
    if (Array.isArray(fallback) && !Array.isArray(parsed)) return fallback
    return parsed as T
  } catch {
    return fallback
  }
}

export function findAssetUsages(
  db: import('node:sqlite').DatabaseSync,
  brand: string,
  assetId: string
): WorkspaceAssetItem['usedBy'] {
  const usedBy: WorkspaceAssetItem['usedBy'] = []

  // Latest revision of each document referencing this asset
  const docs = db
    .prepare(
      `SELECT r.id, r.title, r.attachments FROM revisions r
       JOIN (SELECT id, MAX(revision) AS rev FROM revisions WHERE brand=? GROUP BY id) latest
       ON latest.id = r.id AND latest.rev = r.revision
       WHERE r.brand=?`
    )
    .all(brand, brand) as Array<{ id: string; title: string; attachments: string }>
  for (const d of docs) {
    const list = parseJson<string[]>(d.attachments, [])
    if (list.includes(assetId)) usedBy.push({ kind: 'draft', id: d.id, title: d.title || d.id })
  }

  const camps = db
    .prepare('SELECT id, title, asset_ids_json FROM campaigns WHERE brand=?')
    .all(brand) as Array<{ id: string; title: string; asset_ids_json: string }>
  for (const camp of camps) {
    const list = parseJson<string[]>(camp.asset_ids_json, [])
    if (list.includes(assetId)) usedBy.push({ kind: 'campaign', id: camp.id, title: camp.title })
  }

  const variants = db
    .prepare(
      `SELECT v.id, v.title, c.title AS camp_title, v.asset_ids_json
       FROM campaign_variants v JOIN campaigns c ON c.brand=v.brand AND c.id=v.campaign_id
       WHERE v.brand=?`
    )
    .all(brand) as Array<{ id: string; title: string; camp_title: string; asset_ids_json: string }>
  for (const v of variants) {
    const list = parseJson<string[]>(v.asset_ids_json, [])
    if (list.includes(assetId))
      usedBy.push({ kind: 'variant', id: v.id, title: v.title || v.camp_title })
  }

  const videos = db
    .prepare(
      `SELECT v.id, json_extract(v.cut,'$.title') AS title
    FROM video_sources s JOIN video_projects v ON v.brand=s.brand AND v.id=s.project
    WHERE s.brand=? AND s.asset=?`
    )
    .all(brand, assetId)
  for (const video of videos)
    usedBy.push({ kind: 'video', id: String(video.id), title: String(video.title) })
  return usedBy
}

// Pure deterministic PNG encoder for local cover / carousel card derivatives (zero external deps).
function crc32(buf: Uint8Array) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Uint8Array) {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 4, 'ascii')
  Buffer.from(data).copy(out, 8)
  const crc = crc32(out.subarray(4, 8 + data.length))
  out.writeUInt32BE(crc, 8 + data.length)
  return out
}

export function renderSolidThemePng(
  width: number,
  height: number,
  bgRgb: [number, number, number],
  accentRgb: [number, number, number]
): Uint8Array {
  const rowSize = 1 + width * 4
  const raw = Buffer.alloc(rowSize * height)
  const barHeight = Math.max(8, Math.round(height * 0.08))
  const pad = Math.max(10, Math.round(width * 0.07))
  for (let y = 0; y < height; y++) {
    const rowOff = y * rowSize
    raw[rowOff] = 0
    for (let x = 0; x < width; x++) {
      const px = rowOff + 1 + x * 4
      const inTopBar = y < barHeight
      const inFrame = x >= pad && x < width - pad && y >= pad + barHeight && y < height - pad
      const border =
        inFrame &&
        (x === pad || x === width - pad - 1 || y === pad + barHeight || y === height - pad - 1)
      const rgb = inTopBar || border ? accentRgb : bgRgb
      raw[px] = rgb[0]
      raw[px + 1] = rgb[1]
      raw[px + 2] = rgb[2]
      raw[px + 3] = 255
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return new Uint8Array(
    Buffer.concat([
      sig,
      pngChunk('IHDR', ihdr),
      pngChunk('IDAT', deflateSync(raw)),
      pngChunk('IEND', Buffer.alloc(0))
    ])
  )
}

function escapeHtml(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

// Preserves exact wording and inline image references while wrapping in clean white-theme
// Weixin editorial HTML ($weixin-editorial style). Formatting alone never authorizes publication.
export function formatWeixinEditorialHtml(title: string, body: string, subtitle?: string) {
  const blocks = body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((block) => {
      if (block.startsWith('## ')) {
        return `<h2 style="font-size:18px;font-weight:700;color:#0f1115;margin:26px 0 12px;padding-left:10px;border-left:3px solid #0f1115;line-height:1.4;">${escapeHtml(block.slice(3))}</h2>`
      }
      if (block.startsWith('> ')) {
        return `<blockquote style="margin:18px 0;padding:12px 16px;background:#f8f9fb;border-left:3px solid #4176e6;color:#3f444c;font-size:14.5px;line-height:1.75;border-radius:0 8px 8px 0;">${escapeHtml(block.slice(2))}</blockquote>`
      }
      return `<p style="margin:14px 0;font-size:15.5px;color:#1f2328;line-height:1.85;letter-spacing:0.01em;">${escapeHtml(block).replaceAll('\n', '<br/>')}</p>`
    })
    .join('\n')

  return `<section style="background:#ffffff;color:#0f1115;padding:24px 20px;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Segoe UI',sans-serif;max-width:680px;margin:0 auto;">
  <h1 style="font-size:22px;font-weight:700;line-height:1.38;margin:0 0 8px;color:#0f1115;">${escapeHtml(title)}</h1>
  ${subtitle ? `<p style="font-size:13.5px;color:#61666b;margin:0 0 20px;padding-bottom:16px;border-bottom:1px solid #eceef2;">${escapeHtml(subtitle)}</p>` : '<hr style="border:none;border-top:1px solid #eceef2;margin:16px 0 20px;"/>'}
  ${blocks}
</section>`
}

export function buildXhsCarouselPlan(title: string, body: string) {
  const sentences = body
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const slides: Array<{
    index: number
    role: 'cover' | 'slide' | 'cta'
    heading: string
    copy: string
  }> = [
    {
      index: 1,
      role: 'cover',
      heading: title.slice(0, 20) || 'Cover Slide',
      copy: sentences[0]?.slice(0, 60) || ''
    }
  ]
  const middle = sentences.slice(1, 8)
  middle.forEach((line, idx) => {
    slides.push({
      index: idx + 2,
      role: 'slide',
      heading: `Point ${idx + 1}`,
      copy: line.slice(0, 140)
    })
  })
  if (slides.length < 2) {
    slides.push({
      index: 2,
      role: 'slide',
      heading: 'Key Takeaway',
      copy: body.trim().slice(0, 140)
    })
  }
  slides.push({
    index: slides.length + 1,
    role: 'cta',
    heading: 'Save & Discuss',
    copy: 'Bookmark for later or leave a question in the comments.'
  })
  return slides.slice(0, 9)
}

export const assetsOps = {
  'assets.list': operation(z.strictObject(scope), (c, { brand }) => {
    const rows = c.db
      .prepare(
        `SELECT a.id, a.name, a.mime, length(a.bytes) AS size,
                m.tags_json, m.rights, m.aspect_ratio, m.duration_sec,
                m.cover_frame_ms, m.parent_asset_id, m.packager_kind, m.created_at
         FROM assets a
         LEFT JOIN asset_metadata m ON m.brand = a.brand AND m.asset_id = a.id
         WHERE a.brand = ?
         ORDER BY COALESCE(m.created_at, 0) DESC, a.name ASC`
      )
      .all(brand) as Array<Record<string, unknown>>
    return rows.map((r): WorkspaceAssetItem => {
      const assetId = String(r.id)
      const usedBy = findAssetUsages(c.db, brand, assetId)
      return {
        id: assetId,
        name: String(r.name),
        mime: String(r.mime),
        size: Number(r.size),
        tags: parseJson<string[]>(r.tags_json, []),
        rights: String(r.rights ?? ''),
        aspectRatio: String(r.aspect_ratio ?? ''),
        durationSec:
          r.duration_sec === null || r.duration_sec === undefined ? null : Number(r.duration_sec),
        coverFrameMs:
          r.cover_frame_ms === null || r.cover_frame_ms === undefined ? null : Number(r.cover_frame_ms),
        parentAssetId: String(r.parent_asset_id ?? ''),
        packagerKind: String(r.packager_kind ?? ''),
        createdAt: Number(r.created_at ?? 0),
        usageCount: usedBy.length,
        usedBy
      }
    })
  }),

  'assets.updateMeta': operation(
    z.strictObject({
      ...scope,
      id,
      tags: z.array(z.string().trim().min(1).max(40)).max(20),
      rights: z.string().max(400),
      aspectRatio: z.string().max(24).optional(),
      durationSec: z.number().min(0).max(7200).nullable().optional(),
      coverFrameMs: z.number().int().min(0).max(7_200_000).nullable().optional()
    }),
    (c, input) => {
      const exists = c.db
        .prepare('SELECT 1 FROM assets WHERE brand=? AND id=?')
        .get(input.brand, input.id)
      requireThat(exists, 'forbidden')
      const now = Date.now()
      c.db
        .prepare(
          `INSERT INTO asset_metadata
           (brand, asset_id, tags_json, rights, aspect_ratio, duration_sec, cover_frame_ms, parent_asset_id, packager_kind, created_at)
           VALUES (?,?,?,?,?,?,?,'','',?)
           ON CONFLICT(brand, asset_id) DO UPDATE SET
             tags_json=excluded.tags_json,
             rights=excluded.rights,
             aspect_ratio=COALESCE(NULLIF(excluded.aspect_ratio,''), asset_metadata.aspect_ratio),
             duration_sec=COALESCE(excluded.duration_sec, asset_metadata.duration_sec),
             cover_frame_ms=COALESCE(excluded.cover_frame_ms, asset_metadata.cover_frame_ms)`
        )
        .run(
          input.brand,
          input.id,
          JSON.stringify(input.tags),
          input.rights,
          input.aspectRatio ?? '',
          input.durationSec ?? null,
          input.coverFrameMs ?? null,
          now
        )
      c.changed()
      return { ok: true }
    }
  ),

  'assets.delete': operation(z.strictObject({ ...scope, id }), (c, { brand, id: assetId }) => {
    const exists = c.db.prepare('SELECT 1 FROM assets WHERE brand=? AND id=?').get(brand, assetId)
    requireThat(exists, 'forbidden')
    // Block deleting referenced assets while in use by any draft, campaign or variant.
    const usages = findAssetUsages(c.db, brand, assetId)
    requireThat(usages.length === 0, 'stale')
    transaction(c.db, () => {
      c.db.prepare('DELETE FROM asset_metadata WHERE brand=? AND asset_id=?').run(brand, assetId)
      c.db.prepare('DELETE FROM assets WHERE brand=? AND id=?').run(brand, assetId)
    })
    c.changed()
    return { deleted: assetId }
  }),

  'assets.packageWeixin': operation(
    z.strictObject({
      ...scope,
      title: z.string().trim().min(1).max(120),
      subtitle: z.string().max(240).optional(),
      body: z.string().trim().min(1).max(30000),
      createCover: z.boolean().default(true),
      parentAssetId: z.string().max(64).optional()
    }),
    (c, { brand, title, subtitle, body, createCover, parentAssetId }) => {
      const html = formatWeixinEditorialHtml(title, body, subtitle)
      let coverAsset: { id: string; name: string; size: number; mime: string } | null = null
      if (createCover) {
        const bytes = renderSolidThemePng(900, 383, [255, 255, 255], [15, 17, 21])
        const assetId = randomUUID()
        const name = `weixin-cover-${Date.now()}.png`
        const now = Date.now()
        transaction(c.db, () => {
          c.db
            .prepare('INSERT INTO assets VALUES(?,?,?,?,?)')
            .run(assetId, brand, name, 'image/png', bytes)
          c.db
            .prepare(
              `INSERT INTO asset_metadata
               (brand, asset_id, tags_json, rights, aspect_ratio, duration_sec, cover_frame_ms, parent_asset_id, packager_kind, created_at)
               VALUES (?,?,?,?,?,NULL,NULL,?,?,?)`
            )
            .run(
              brand,
              assetId,
              JSON.stringify(['weixin-cover', 'white-theme']),
              'Generated locally by Weixin Editorial Packager',
              '2.35:1',
              parentAssetId ?? '',
              'weixin-editorial',
              now
            )
        })
        c.changed()
        coverAsset = { id: assetId, name, size: bytes.byteLength, mime: 'image/png' }
      }
      return { html, coverAsset }
    }
  ),

  'assets.packageCarousel': operation(
    z.strictObject({
      ...scope,
      title: z.string().trim().min(1).max(120),
      body: z.string().trim().min(1).max(10000),
      saveCoverAsset: z.boolean().default(true),
      parentAssetId: z.string().max(64).optional()
    }),
    (c, { brand, title, body, saveCoverAsset, parentAssetId }) => {
      const slides = buildXhsCarouselPlan(title, body)
      let coverAsset: { id: string; name: string; size: number; mime: string } | null = null
      if (saveCoverAsset) {
        const bytes = renderSolidThemePng(600, 800, [250, 246, 242], [255, 36, 66])
        const assetId = randomUUID()
        const name = `xhs-carousel-cover-${Date.now()}.png`
        const now = Date.now()
        transaction(c.db, () => {
          c.db
            .prepare('INSERT INTO assets VALUES(?,?,?,?,?)')
            .run(assetId, brand, name, 'image/png', bytes)
          c.db
            .prepare(
              `INSERT INTO asset_metadata
               (brand, asset_id, tags_json, rights, aspect_ratio, duration_sec, cover_frame_ms, parent_asset_id, packager_kind, created_at)
               VALUES (?,?,?,?,?,NULL,NULL,?,?,?)`
            )
            .run(
              brand,
              assetId,
              JSON.stringify(['xhs-carousel', '3:4']),
              'Generated locally by Xiaohongshu Carousel Packager',
              '3:4',
              parentAssetId ?? '',
              'xhs-carousel',
              now
            )
        })
        c.changed()
        coverAsset = { id: assetId, name, size: bytes.byteLength, mime: 'image/png' }
      }
      return { slides, coverAsset }
    }
  )
}
