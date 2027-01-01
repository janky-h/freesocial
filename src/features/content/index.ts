import { createHash, randomUUID } from 'node:crypto'
import { open, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { id, operation, scope, type Context } from '../../main/runtime/core/operation'
import { requireThat } from '../../main/runtime/core/storage'

export { contentSchema } from './schema'

const MD_EXT = new Set(['.md', '.markdown', '.mdx'])
const MEDIA_MIMES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm'
}
const SKIP_DIRS = new Set(['node_modules', '.git', '.obsidian', '.trash', '.DS_Store', 'dist', 'out'])
const MAX_MD_BYTES = 2 * 1024 * 1024
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_FILES = 500
const MAX_DEPTH = 4

export type ContentSource = {
  id: string
  kind: 'folder' | 'file'
  path: string
  name: string
  addedAt: number
}

export type ContentItem = {
  id: string
  sourceId: string
  sourceName: string
  path: string
  fileName: string
  relativePath: string
  title: string
  excerpt: string
  tags: string[]
  wordCount: number
  imageCount: number
  size: number
  modifiedAt: number
  missing?: boolean
}

export type LocalMediaRef = {
  raw: string
  path: string
  name: string
  mime: string
  size: number
}

export type ContentDocument = ContentItem & {
  markdown: string
  frontmatter: Record<string, string>
  body: string
  images: Record<string, string>
  media: LocalMediaRef[]
}

function hashPath(p: string) {
  return createHash('sha256').update(p).digest('hex').slice(0, 24)
}

function isWithin(root: string, target: string) {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export function splitFrontmatter(markdown: string): {
  frontmatter: Record<string, string>
  body: string
} {
  const normalized = markdown.replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) return { frontmatter: {}, body: normalized }
  const end = normalized.indexOf('\n---\n', 4)
  if (end < 0) return { frontmatter: {}, body: normalized }
  const rawBlock = normalized.slice(4, end)
  const frontmatter: Record<string, string> = {}
  for (const line of rawBlock.split('\n')) {
    const match = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/)
    if (!match) continue
    const val = match[2].trim().replace(/^['"]|['"]$/g, '')
    if (val) frontmatter[match[1].toLowerCase()] = val
  }
  return { frontmatter, body: normalized.slice(end + 5) }
}

export function extractMediaLinks(markdown: string, frontmatter: Record<string, string>): string[] {
  const refs = new Set<string>()
  for (const key of ['cover', 'image', 'thumbnail', 'video', 'media']) {
    const val = frontmatter[key]
    if (!val) continue
    for (const part of val
      .replace(/^\[|\]$/g, '')
      .split(',')
      .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean)) {
      if (!/^https?:\/\//i.test(part) && !part.startsWith('data:')) refs.add(part)
    }
  }
  const mdImage = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
  let m: RegExpExecArray | null
  while ((m = mdImage.exec(markdown)) !== null) {
    const raw = m[1].replace(/^<|>$/g, '')
    if (raw && !/^https?:\/\//i.test(raw) && !raw.startsWith('data:')) refs.add(raw)
  }
  const wikiImage = /!\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g
  while ((m = wikiImage.exec(markdown)) !== null) {
    const raw = m[1].trim()
    if (raw && !/^https?:\/\//i.test(raw)) refs.add(raw)
  }
  return [...refs]
}

export function summarizeMarkdown(fileName: string, markdown: string) {
  const { frontmatter, body } = splitFrontmatter(markdown)
  const heading = body
    .match(/^#\s+(.+)$/m)?.[1]
    ?.replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    .trim()
  const title = (frontmatter.title || heading || fileName.replace(/\.(md|markdown|mdx)$/i, '')).slice(
    0,
    240
  )
  const plain = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/!\[\[[^\]]*\]\]/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    .replace(/[*_~`>#-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const excerpt = plain.slice(0, 180)
  const cjk = (plain.match(/[\u4e00-\u9fff]/g) || []).length
  const words = (plain.replace(/[\u4e00-\u9fff]/g, ' ').match(/\S+/g) || []).length
  const tags = (frontmatter.tags || frontmatter.tag || '')
    .replace(/^\[|\]$/g, '')
    .split(/[,，\s]+/)
    .map((s) => s.replace(/^#/, '').trim())
    .filter(Boolean)
    .slice(0, 10)
  const mediaRefs = extractMediaLinks(body, frontmatter)
  return {
    title,
    excerpt,
    tags,
    wordCount: cjk + words,
    imageCount: mediaRefs.length,
    frontmatter,
    body,
    mediaRefs
  }
}

function listSources(db: DatabaseSync, brand: string): ContentSource[] {
  return db
    .prepare(
      'SELECT id,kind,path,name,added_at AS addedAt FROM content_sources WHERE brand=? ORDER BY added_at DESC'
    )
    .all(brand) as ContentSource[]
}

async function scanFolder(root: string, current: string, depth: number, out: string[]): Promise<void> {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return
  let entries
  try {
    entries = await readdir(current, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (out.length >= MAX_FILES) break
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue
    const full = join(current, entry.name)
    if (entry.isDirectory()) {
      await scanFolder(root, full, depth + 1, out)
    } else if (entry.isFile() && MD_EXT.has(extname(entry.name).toLowerCase())) {
      const real = await realpath(full).catch(() => null)
      if (real && isWithin(root, real)) out.push(real)
    }
  }
}

export async function resolveApprovedMarkdown(
  db: DatabaseSync,
  brand: string,
  targetPath: string
): Promise<{ real: string; root: string; source: ContentSource }> {
  const sources = listSources(db, brand)
  const real = await realpath(targetPath).catch(() => null)
  requireThat(real && MD_EXT.has(extname(real).toLowerCase()), 'forbidden')
  for (const source of sources) {
    if (source.kind === 'file' && source.path === real) {
      return { real, root: dirname(real), source }
    }
    if (source.kind === 'folder' && isWithin(source.path, real)) {
      return { real, root: source.path, source }
    }
  }
  requireThat(false, 'forbidden')
}

export async function readApprovedMarkdown(
  db: DatabaseSync,
  brand: string,
  targetPath: string,
  includePreviewData = true
): Promise<ContentDocument> {
  const { real, root, source } = await resolveApprovedMarkdown(db, brand, targetPath)
  const info = await stat(real).catch(() => null)
  requireThat(info?.isFile() && info.size <= MAX_MD_BYTES, 'size')
  if (!info) throw new Error('missing')
  const markdown = await readFile(real, 'utf8')
  const fileName = basename(real)
  const relativePath = source.kind === 'folder' ? relative(root, real).split(sep).join('/') : fileName
  const summary = summarizeMarkdown(fileName, markdown)
  const baseDir = dirname(real)
  const images: Record<string, string> = {}
  const media: LocalMediaRef[] = []

  for (const raw of summary.mediaRefs.slice(0, 12)) {
    let decoded = raw
    try {
      decoded = decodeURIComponent(raw)
    } catch {
      decoded = raw
    }
    if (isAbsolute(decoded)) continue
    const candidate = resolve(baseDir, decoded)
    const mediaReal = await realpath(candidate).catch(() => null)
    if (!mediaReal || !isWithin(root, mediaReal)) continue
    const mime = MEDIA_MIMES[extname(mediaReal).toLowerCase()]
    if (!mime) continue
    const mStat = await stat(mediaReal).catch(() => null)
    if (!mStat?.isFile() || mStat.size === 0 || mStat.size > 48 * 1024 * 1024) continue
    media.push({
      raw,
      path: mediaReal,
      name: basename(mediaReal),
      mime,
      size: mStat.size
    })
    if (includePreviewData && mime.startsWith('image/') && mStat.size <= MAX_IMAGE_BYTES) {
      const bytes = await readFile(mediaReal).catch(() => null)
      if (bytes) images[raw] = `data:${mime};base64,${bytes.toString('base64')}`
    }
  }

  return {
    id: hashPath(real),
    sourceId: source.id,
    sourceName: source.name,
    path: real,
    fileName,
    relativePath,
    title: summary.title,
    excerpt: summary.excerpt,
    tags: summary.tags,
    wordCount: summary.wordCount,
    imageCount: media.length,
    size: info.size,
    modifiedAt: Math.round(info.mtimeMs),
    markdown,
    frontmatter: summary.frontmatter,
    body: summary.body,
    images,
    media
  }
}

export async function stageLocalMedia(
  c: Context,
  brand: string,
  refs: LocalMediaRef[]
): Promise<string[]> {
  const assetIds: string[] = []
  for (const ref of refs.slice(0, 12)) {
    if (
      !['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'].includes(
        ref.mime
      )
    )
      continue
    const file = await open(ref.path, 'r').catch(() => null)
    if (!file) continue
    try {
      const info = await file.stat()
      if (!info.isFile() || info.size <= 0 || info.size > 48 * 1024 * 1024) continue
      const bytes = Buffer.alloc(info.size)
      let pos = 0
      while (pos < info.size) {
        const { bytesRead } = await file.read(bytes, pos, Math.min(1024 * 1024, info.size - pos), pos)
        if (bytesRead <= 0) break
        pos += bytesRead
      }
      if (pos !== info.size) continue
      const assetId = randomUUID()
      c.db.prepare('INSERT INTO assets VALUES(?,?,?,?,?)').run(assetId, brand, ref.name, ref.mime, bytes)
      assetIds.push(assetId)
    } finally {
      await file.close()
    }
  }
  return assetIds
}

export const content = {
  'content.addFolder': operation(z.strictObject(scope), async (c, a) => {
    const picked = await c.ports.selectFolder()
    if (!picked) return null
    const real = await realpath(picked).catch(() => null)
    const info = real ? await stat(real).catch(() => null) : null
    requireThat(real && info?.isDirectory(), 'invalid')
    const id = randomUUID()
    const name = basename(real) || real
    c.db
      .prepare(
        `INSERT INTO content_sources(id,brand,kind,path,name,added_at) VALUES(?,?,?,?,?,?)
         ON CONFLICT(brand,path) DO UPDATE SET name=excluded.name`
      )
      .run(id, a.brand, 'folder', real, name, Date.now())
    c.changed()
    return { id, kind: 'folder' as const, path: real, name }
  }),

  'content.addFiles': operation(z.strictObject(scope), async (c, a) => {
    const picked = (await c.ports.selectMarkdownFiles?.()) ?? []
    if (!picked.length) return []
    const added: Array<{ id: string; kind: 'file'; path: string; name: string }> = []
    for (const filePath of picked.slice(0, 50)) {
      const real = await realpath(filePath).catch(() => null)
      const info = real ? await stat(real).catch(() => null) : null
      if (!real || !info?.isFile() || !MD_EXT.has(extname(real).toLowerCase())) continue
      const id = randomUUID()
      const name = basename(real)
      c.db
        .prepare(
          `INSERT INTO content_sources(id,brand,kind,path,name,added_at) VALUES(?,?,?,?,?,?)
           ON CONFLICT(brand,path) DO UPDATE SET name=excluded.name`
        )
        .run(id, a.brand, 'file', real, name, Date.now())
      added.push({ id, kind: 'file', path: real, name })
    }
    if (added.length) c.changed()
    return added
  }),

  'content.removeSource': operation(z.strictObject({ ...scope, id }), (c, a) => {
    const res = c.db.prepare('DELETE FROM content_sources WHERE brand=? AND id=?').run(a.brand, a.id)
    requireThat(res.changes > 0, 'forbidden')
    c.changed()
    return true
  }),

  'content.list': operation(z.strictObject(scope), async (c, a) => {
    const sources = listSources(c.db, a.brand)
    const seen = new Set<string>()
    const items: ContentItem[] = []

    for (const source of sources) {
      c.signal.throwIfAborted()
      if (source.kind === 'folder') {
        const files: string[] = []
        await scanFolder(source.path, source.path, 0, files)
        for (const filePath of files) {
          if (seen.has(filePath)) continue
          seen.add(filePath)
          const info = await stat(filePath).catch(() => null)
          if (!info?.isFile() || info.size > MAX_MD_BYTES) continue
          const md = await readFile(filePath, 'utf8').catch(() => null)
          if (md === null) continue
          const fileName = basename(filePath)
          const s = summarizeMarkdown(fileName, md)
          items.push({
            id: hashPath(filePath),
            sourceId: source.id,
            sourceName: source.name,
            path: filePath,
            fileName,
            relativePath: relative(source.path, filePath).split(sep).join('/'),
            title: s.title,
            excerpt: s.excerpt,
            tags: s.tags,
            wordCount: s.wordCount,
            imageCount: s.imageCount,
            size: info.size,
            modifiedAt: Math.round(info.mtimeMs)
          })
        }
      } else {
        if (seen.has(source.path)) continue
        seen.add(source.path)
        const info = await stat(source.path).catch(() => null)
        if (!info?.isFile()) {
          items.push({
            id: hashPath(source.path),
            sourceId: source.id,
            sourceName: source.name,
            path: source.path,
            fileName: source.name,
            relativePath: source.name,
            title: source.name.replace(/\.(md|markdown|mdx)$/i, ''),
            excerpt: '',
            tags: [],
            wordCount: 0,
            imageCount: 0,
            size: 0,
            modifiedAt: source.addedAt,
            missing: true
          })
          continue
        }
        if (info.size > MAX_MD_BYTES) continue
        const md = await readFile(source.path, 'utf8').catch(() => null)
        if (md === null) continue
        const s = summarizeMarkdown(source.name, md)
        items.push({
          id: hashPath(source.path),
          sourceId: source.id,
          sourceName: source.name,
          path: source.path,
          fileName: source.name,
          relativePath: source.name,
          title: s.title,
          excerpt: s.excerpt,
          tags: s.tags,
          wordCount: s.wordCount,
          imageCount: s.imageCount,
          size: info.size,
          modifiedAt: Math.round(info.mtimeMs)
        })
      }
    }

    items.sort((x, y) => y.modifiedAt - x.modifiedAt)
    return { sources, items }
  }),

  'content.read': operation(
    z.strictObject({ ...scope, path: z.string().min(1).max(2048) }),
    async (c, a) => readApprovedMarkdown(c.db, a.brand, a.path, true)
  ),

  'content.export': operation(
    z.strictObject({ ...scope, path: z.string().min(1).max(2048) }),
    async (c, a) => {
      const doc = await readApprovedMarkdown(c.db, a.brand, a.path, false)
      const staged = await stageLocalMedia(c, a.brand, doc.media)
      const docId = randomUUID()
      const now = Date.now()
      c.db.prepare('INSERT INTO documents VALUES(?,?,NULL,NULL)').run(docId, a.brand)
      c.db
        .prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?,NULL)')
        .run(a.brand, docId, 1, doc.title, doc.body, now, JSON.stringify(staged))
      c.changed()
      return { id: docId, revision: 1 }
    }
  )
}
