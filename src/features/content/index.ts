import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { id, operation, scope, type Context } from '../../main/runtime/core/operation'
import { requireThat } from '../../main/runtime/core/storage'
import { engine, engineId } from '../social/engine'
import type { AgentArtifact } from '../setup/launch'
import { SAFE_EFFORT_RE, SAFE_MODEL_RE } from '../../shared/agents'
import { coverPresetFor, inferCoverPreset, parseImageDimensions } from '../../shared/covers'

export { contentSchema, ensureContentSessionModel } from './schema'

const optionalModel = z
  .union([z.literal(''), z.string().trim().regex(SAFE_MODEL_RE)])
  .nullable()
  .optional()
const optionalEffort = z
  .union([z.literal(''), z.string().trim().regex(SAFE_EFFORT_RE)])
  .nullable()
  .optional()
const coverPresetId = z.string().refine((v) => !!coverPresetFor(v), 'invalid')

const MAX_FILE_BYTES = 48 * 1024 * 1024
const MAX_IMAGE_PREVIEW_BYTES = 16 * 1024 * 1024
const MAX_TEXT_PREVIEW_BYTES = 128 * 1024
const MAX_TEXT_INLINE_BYTES = 24 * 1024
const MAX_TOTAL_TEXT_INLINE_BYTES = 48 * 1024
const MAX_FILES_PER_SESSION = 32

const EXT_MIMES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.mdx': 'text/markdown',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.yaml': 'text/yaml',
  '.yml': 'text/yaml',
  '.html': 'text/html',
  '.xml': 'application/xml',
  '.pdf': 'application/pdf'
}

const PUBLISHABLE_MEDIA_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'video/webm'
])

const TEXT_EXTS = new Set([
  '.md',
  '.markdown',
  '.mdx',
  '.txt',
  '.json',
  '.csv',
  '.yaml',
  '.yml',
  '.html',
  '.xml',
  '.svg',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.py',
  '.sh',
  '.css'
])

export type ContentMessage = {
  id: string
  sessionId: string
  role: 'user' | 'assistant'
  content: string
  engine: string | null
  createdAt: number
}

export type SessionFile = {
  id: string
  sessionId: string
  name: string
  storedName: string
  mime: string
  size: number
  width?: number
  height?: number
  path: string
  messageId: string | null
  source: 'upload' | 'generated'
  previewUrl?: string
  textContent?: string
  createdAt: number
}

export type SessionCover = {
  id: string
  sessionId: string
  presetId: string
  name: string
  storedName: string
  mime: string
  size: number
  width: number
  height: number
  path: string
  source: 'upload' | 'generated'
  previewUrl?: string
  createdAt: number
}

export type ContentSessionSummary = {
  id: string
  title: string
  engine: string
  model: string | null
  effort: string | null
  messageCount: number
  fileCount: number
  coverCount: number
  wordCount: number
  excerpt: string
  coverPreviewUrl?: string
  coverName?: string
  folderPath: string
  createdAt: number
  updatedAt: number
}

export type ContentSessionDetail = {
  session: ContentSessionSummary
  messages: ContentMessage[]
  files: SessionFile[]
  covers: SessionCover[]
  folderPath: string
  latestMarkdown: string
  transcript: string
}

function guessMime(name: string, provided?: string) {
  const ext = extname(name).toLowerCase()
  if (EXT_MIMES[ext]) return EXT_MIMES[ext]
  if (provided && /^[a-z0-9.+\-]+\/[a-z0-9.+\-]+$/i.test(provided)) return provided.toLowerCase()
  return 'application/octet-stream'
}

function isTextFile(name: string, mime: string) {
  return (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    TEXT_EXTS.has(extname(name).toLowerCase())
  )
}

function sanitizeFileName(raw: string) {
  const base = basename(raw)
    .replace(/[\u0000-\u001f/\\:*?"<>|]/g, '_')
    .trim()
  const clean = base.replace(/^\.+/, '') || 'file'
  return clean.slice(0, 140)
}

export function sessionFolder(sessionsDir: string, brand: string, sessionId: string) {
  return join(sessionsDir, brand, sessionId)
}

function countWords(text: string) {
  const plain = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    .replace(/[*_~`>#-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const cjk = (plain.match(/[\u4e00-\u9fff]/g) || []).length
  const words = (plain.replace(/[\u4e00-\u9fff]/g, ' ').match(/\S+/g) || []).length
  return { count: cjk + words, excerpt: plain.slice(0, 180) }
}

function deriveChatTitle(fallback: string, assistantReply: string) {
  const heading = assistantReply
    .match(/^#{1,2}\s+(.+)$/m)?.[1]
    ?.replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    .replace(/[*_`~]/g, '')
    .trim()
  if (heading && heading.length >= 2) return heading.slice(0, 120)
  const firstLine = fallback
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
  return (firstLine || 'Untitled chat').slice(0, 80)
}

export function formatSessionTranscript(
  title: string,
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  files: Array<{ name: string; mime: string; size: number }> = []
) {
  const parts: string[] = []
  if (title) parts.push(`# ${title}`)
  if (files.length) {
    parts.push(
      '## Attached files\n' +
        files
          .map((f) => `- ${f.name} (${f.mime}, ${Math.max(1, Math.round(f.size / 1024))} KB)`)
          .join('\n')
    )
  }
  for (const m of messages) {
    parts.push(`### ${m.role === 'user' ? 'User' : 'Assistant'}\n${m.content.trim()}`)
  }
  return parts.join('\n\n')
}

function listSessionMessages(db: DatabaseSync, brand: string, sessionId: string): ContentMessage[] {
  return db
    .prepare(
      `SELECT id,session_id AS sessionId,role,content,engine,created_at AS createdAt
       FROM content_messages
       WHERE brand=? AND session_id=?
       ORDER BY created_at ASC, rowid ASC`
    )
    .all(brand, sessionId) as ContentMessage[]
}

function listSessionFileRows(
  db: DatabaseSync,
  sessionsDir: string,
  brand: string,
  sessionId: string
): SessionFile[] {
  const folder = join(sessionFolder(sessionsDir, brand, sessionId), 'files')
  const rows = db
    .prepare(
      `SELECT id,session_id AS sessionId,name,stored_name AS storedName,mime,size,
              message_id AS messageId,source,created_at AS createdAt
       FROM content_session_files
       WHERE brand=? AND session_id=?
       ORDER BY created_at ASC, rowid ASC`
    )
    .all(brand, sessionId) as Array<{
    id: string
    sessionId: string
    name: string
    storedName: string
    mime: string
    size: number
    messageId: string | null
    source: string | null
    createdAt: number
  }>
  return rows.map((r) => ({
    ...r,
    messageId: r.messageId ?? null,
    source: r.source === 'generated' ? 'generated' : 'upload',
    path: join(folder, r.storedName)
  }))
}

function listSessionCoverRows(
  db: DatabaseSync,
  sessionsDir: string,
  brand: string,
  sessionId: string
): SessionCover[] {
  const folder = join(sessionFolder(sessionsDir, brand, sessionId), 'covers')
  const rows = db
    .prepare(
      `SELECT id,session_id AS sessionId,preset_id AS presetId,name,stored_name AS storedName,
              mime,size,width,height,source,created_at AS createdAt
       FROM content_session_covers
       WHERE brand=? AND session_id=?
       ORDER BY created_at DESC, rowid DESC`
    )
    .all(brand, sessionId) as Array<{
    id: string
    sessionId: string
    presetId: string
    name: string
    storedName: string
    mime: string
    size: number
    width: number
    height: number
    source: string | null
    createdAt: number
  }>
  return rows.map((r) => ({
    ...r,
    source: r.source === 'generated' ? 'generated' : 'upload',
    path: join(folder, r.storedName)
  }))
}

async function readLatestCoverPreview(
  db: DatabaseSync,
  sessionsDir: string,
  brand: string,
  sessionId: string
): Promise<{ previewUrl?: string; name?: string }> {
  const cover = db
    .prepare(
      `SELECT name,stored_name AS storedName,mime,size
       FROM content_session_covers
       WHERE brand=? AND session_id=?
       ORDER BY created_at DESC, rowid DESC LIMIT 1`
    )
    .get(brand, sessionId) as
    { name: string; storedName: string; mime: string; size: number } | undefined
  if (cover && cover.mime.startsWith('image/') && cover.size <= MAX_IMAGE_PREVIEW_BYTES) {
    try {
      const fullPath = join(sessionFolder(sessionsDir, brand, sessionId), 'covers', cover.storedName)
      const buf = await readFile(fullPath)
      if (buf.length <= MAX_IMAGE_PREVIEW_BYTES) {
        return {
          previewUrl: `data:${cover.mime};base64,${buf.toString('base64')}`,
          name: cover.name
        }
      }
    } catch {
      /* fall through to generated image artifact */
    }
  }
  const generated = db
    .prepare(
      `SELECT name,stored_name AS storedName,mime,size
       FROM content_session_files
       WHERE brand=? AND session_id=? AND source='generated' AND mime LIKE 'image/%'
       ORDER BY created_at DESC, rowid DESC LIMIT 1`
    )
    .get(brand, sessionId) as
    { name: string; storedName: string; mime: string; size: number } | undefined
  if (generated && generated.size <= MAX_IMAGE_PREVIEW_BYTES) {
    try {
      const fullPath = join(sessionFolder(sessionsDir, brand, sessionId), 'files', generated.storedName)
      const buf = await readFile(fullPath)
      if (buf.length <= MAX_IMAGE_PREVIEW_BYTES) {
        return {
          previewUrl: `data:${generated.mime};base64,${buf.toString('base64')}`,
          name: generated.name
        }
      }
    } catch {
      /* ignore unreadable file */
    }
  }
  return {}
}

function summarizeSessionRow(
  sessionsDir: string,
  brand: string,
  row: {
    id: string
    title: string
    engine: string
    model: string | null
    effort: string | null
    createdAt: number
    updatedAt: number
  },
  messages: ContentMessage[],
  fileCount: number,
  coverCount = 0,
  coverPreview?: { previewUrl?: string; name?: string }
): ContentSessionSummary {
  const latestAssistant = [...messages].reverse().find((m) => m.role === 'assistant')
  const latestAny = messages[messages.length - 1]
  const sample = latestAssistant?.content || latestAny?.content || ''
  const { count, excerpt } = countWords(sample)
  return {
    id: row.id,
    title: row.title,
    engine: row.engine,
    model: row.model ?? null,
    effort: row.effort ?? null,
    messageCount: messages.length,
    fileCount,
    coverCount,
    wordCount: count,
    excerpt,
    ...(coverPreview?.previewUrl ? { coverPreviewUrl: coverPreview.previewUrl } : {}),
    ...(coverPreview?.name ? { coverName: coverPreview.name } : {}),
    folderPath: sessionFolder(sessionsDir, brand, row.id),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  }
}

export async function readContentSession(
  db: DatabaseSync,
  sessionsDir: string,
  brand: string,
  sessionId: string,
  includePreviews = false
): Promise<ContentSessionDetail> {
  const row = db
    .prepare(
      `SELECT id,title,engine,model,effort,created_at AS createdAt,updated_at AS updatedAt
       FROM content_sessions WHERE brand=? AND id=?`
    )
    .get(brand, sessionId) as
    | {
        id: string
        title: string
        engine: string
        model: string | null
        effort: string | null
        createdAt: number
        updatedAt: number
      }
    | undefined
  requireThat(row, 'forbidden')
  const messages = listSessionMessages(db, brand, sessionId)
  const files = listSessionFileRows(db, sessionsDir, brand, sessionId)
  const covers = listSessionCoverRows(db, sessionsDir, brand, sessionId)
  if (includePreviews) {
    for (const f of files) {
      if (f.mime.startsWith('image/') && f.size <= MAX_IMAGE_PREVIEW_BYTES) {
        const bytes = await readFile(f.path).catch(() => null)
        if (bytes) {
          f.previewUrl = `data:${f.mime};base64,${bytes.toString('base64')}`
          const dims = parseImageDimensions(new Uint8Array(bytes), f.mime)
          if (dims.width > 0 && dims.height > 0) {
            f.width = dims.width
            f.height = dims.height
          }
          if (f.mime === 'image/svg+xml' && f.size <= MAX_TEXT_PREVIEW_BYTES) {
            f.textContent = bytes.toString('utf8')
          }
        }
      } else if (isTextFile(f.name, f.mime) && f.size <= MAX_TEXT_PREVIEW_BYTES) {
        const text = await readFile(f.path, 'utf8').catch(() => null)
        if (text !== null) f.textContent = text
      }
    }
    for (const cv of covers) {
      if (cv.mime.startsWith('image/') && cv.size <= MAX_IMAGE_PREVIEW_BYTES) {
        const bytes = await readFile(cv.path).catch(() => null)
        if (bytes) cv.previewUrl = `data:${cv.mime};base64,${bytes.toString('base64')}`
      }
    }
  }
  const folderPath = sessionFolder(sessionsDir, brand, sessionId)
  const session = summarizeSessionRow(sessionsDir, brand, row, messages, files.length, covers.length)
  const latestAssistant = [...messages].reverse().find((m) => m.role === 'assistant')
  const latestMarkdown = latestAssistant?.content || messages[messages.length - 1]?.content || ''
  const transcript = formatSessionTranscript(row.title, messages, files)
  return { session, messages, files, covers, folderPath, latestMarkdown, transcript }
}

async function syncSessionDisk(
  db: DatabaseSync,
  sessionsDir: string,
  brand: string,
  sessionId: string
): Promise<ContentSessionDetail> {
  const detail = await readContentSession(db, sessionsDir, brand, sessionId, false)
  const filesDir = join(detail.folderPath, 'files')
  const coversDir = join(detail.folderPath, 'covers')
  await mkdir(filesDir, { recursive: true, mode: 0o700 })
  await mkdir(coversDir, { recursive: true, mode: 0o700 })
  await writeFile(
    join(detail.folderPath, 'session.json'),
    JSON.stringify(
      {
        session: detail.session,
        files: detail.files.map(({ previewUrl: _, textContent: __, ...f }) => f),
        covers: detail.covers.map(({ previewUrl: _, ...cv }) => cv),
        messages: detail.messages
      },
      null,
      2
    ),
    { mode: 0o600 }
  )
  await writeFile(join(detail.folderPath, 'transcript.md'), detail.transcript, { mode: 0o600 })
  if (detail.latestMarkdown) {
    await writeFile(join(detail.folderPath, 'latest.md'), detail.latestMarkdown, { mode: 0o600 })
  }
  return detail
}

async function readAttachedTextContext(files: SessionFile[]) {
  const sections: string[] = []
  let totalBytes = 0
  for (const f of files) {
    if (!isTextFile(f.name, f.mime)) continue
    if (totalBytes >= MAX_TOTAL_TEXT_INLINE_BYTES) break
    const raw = await readFile(f.path, 'utf8').catch(() => null)
    if (!raw) continue
    const slice = raw.slice(0, Math.min(MAX_TEXT_INLINE_BYTES, MAX_TOTAL_TEXT_INLINE_BYTES - totalBytes))
    totalBytes += slice.length
    sections.push(`--- File: ${f.name} ---\n${slice}`)
  }
  return sections.join('\n\n')
}

async function buildChatPrompt(
  messages: ContentMessage[],
  files: SessionFile[],
  folderPath: string,
  coverPresetIdValue?: string | null
) {
  const history = messages.slice(-24)
  const turns = history
    .map((m) => `[${m.role === 'user' ? 'User' : 'Assistant'}]\n${m.content.trim()}`)
    .join('\n\n')
    .slice(-56000)

  const fileList = files.length
    ? [
        `Session workspace folder: ${folderPath}`,
        'Attached files in this session:',
        ...files.map((f) => `- ${f.name} (${f.mime}, ${Math.max(1, Math.round(f.size / 1024))} KB)`),
        ''
      ].join('\n')
    : ''

  const textContext = files.length ? await readAttachedTextContext(files) : ''
  const coverPreset = coverPresetIdValue ? coverPresetFor(coverPresetIdValue) : undefined

  if (coverPreset) {
    return [
      'You are collaborating with the user in cover design mode inside a content session.',
      `Target cover preset: ${coverPreset.id} — ${coverPreset.width}x${coverPreset.height} (${coverPreset.ratio}) for ${coverPreset.use.en}.`,
      'Non-interactive single-pass rules: Do NOT ask clarifying questions, do NOT wait for user input, and do NOT inspect workspace files. Always follow the latest user instructions and conversation content.',
      `- Generate or refine ONE high-impact cover image composed specifically for the ${coverPreset.ratio} (${coverPreset.width}x${coverPreset.height}) frame.`,
      '- Call your image generation tool once immediately to produce a clean PNG/JPEG cover image (only if no image generation tool exists, output a standalone ```svg ... ``` graphic with exact viewBox="0 0 ' +
        coverPreset.width +
        ' ' +
        coverPreset.height +
        '"), then reply with a concise 1-2 sentence summary of the cover design so the user can review and tune it further.',
      '',
      ...(fileList ? [fileList] : []),
      ...(textContext ? ['Attached file contents:', textContext, ''] : []),
      turns
    ].join('\n')
  }

  return [
    'You are collaborating with the user to create and refine social media content in clean Markdown.',
    'Use the full conversation history and any attached session files below. Reply directly with the drafted or revised Markdown content or answer the user request clearly without unnecessary meta-commentary.',
    '',
    ...(fileList ? [fileList] : []),
    ...(textContext ? ['Attached file contents:', textContext, ''] : []),
    turns
  ].join('\n')
}

export async function buildSessionPublishTranscript(detail: ContentSessionDetail) {
  const textContext = detail.files.length ? await readAttachedTextContext(detail.files) : ''
  return textContext
    ? `${detail.transcript}\n\n## Attached file contents\n${textContext}`
    : detail.transcript
}

export function resolveSessionArtifactSelection(
  detail: ContentSessionDetail,
  artifactIds?: string[]
): {
  detail: ContentSessionDetail
  files: SessionFile[]
  labels: string[]
} {
  if (!artifactIds || artifactIds.length === 0) {
    return {
      detail,
      files: detail.files,
      labels: detail.files.map((f) => f.name)
    }
  }
  const uniqueIds = [...new Set(artifactIds)]
  const selectedFiles: SessionFile[] = []
  const selectedDrafts: ContentMessage[] = []
  let includeTranscript = false
  const labels: string[] = []

  for (const rawId of uniqueIds) {
    if (rawId === 'transcript') {
      includeTranscript = true
      labels.push('transcript.md')
    } else if (rawId.startsWith('file:')) {
      const fileId = rawId.slice(5)
      const found = detail.files.find((f) => f.id === fileId)
      requireThat(found, 'forbidden')
      selectedFiles.push(found)
      labels.push(found.name)
    } else if (rawId.startsWith('draft:')) {
      const msgId = rawId.slice(6)
      const found = detail.messages.find((m) => m.id === msgId && m.role === 'assistant')
      requireThat(found, 'forbidden')
      selectedDrafts.push(found)
      const heading = found.content.match(/^#{1,2}\s+(.+)$/m)?.[1]?.trim()
      labels.push(heading ? heading.slice(0, 60) : 'Markdown draft')
    } else {
      requireThat(false, 'invalid')
    }
  }

  const sections: string[] = []
  if (selectedDrafts.length) {
    for (const draft of selectedDrafts) {
      sections.push(draft.content.trim())
    }
  }
  if (includeTranscript) {
    sections.push(detail.transcript)
  }
  if (selectedFiles.length) {
    sections.push(
      '## Selected media & files\n' +
        selectedFiles
          .map((f) => `- ${f.name} (${f.mime}, ${Math.max(1, Math.round(f.size / 1024))} KB)`)
          .join('\n')
    )
  }
  const combinedTranscript =
    sections.join('\n\n') || `# ${detail.session.title}\n\n${detail.latestMarkdown || detail.transcript}`
  const latestMarkdown =
    selectedDrafts[selectedDrafts.length - 1]?.content ||
    (includeTranscript ? detail.latestMarkdown : '') ||
    detail.session.title

  return {
    detail: {
      ...detail,
      files: selectedFiles,
      latestMarkdown,
      transcript: combinedTranscript
    },
    files: selectedFiles,
    labels
  }
}

export async function stageSessionCover(
  c: Context,
  brand: string,
  cover: SessionCover
): Promise<string | null> {
  if (!PUBLISHABLE_MEDIA_MIMES.has(cover.mime)) return null
  const handle = await open(cover.path, 'r').catch(() => null)
  if (!handle) return null
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size <= 0 || info.size > MAX_FILE_BYTES) return null
    const bytes = Buffer.alloc(info.size)
    let pos = 0
    while (pos < info.size) {
      const { bytesRead } = await handle.read(bytes, pos, Math.min(1024 * 1024, info.size - pos), pos)
      if (bytesRead <= 0) break
      pos += bytesRead
    }
    if (pos !== info.size) return null
    const assetId = randomUUID()
    c.db
      .prepare('INSERT INTO assets VALUES(?,?,?,?,?)')
      .run(assetId, brand, cover.name, cover.mime, bytes)
    return assetId
  } finally {
    await handle.close()
  }
}

async function persistSessionCover(
  c: Context,
  brand: string,
  sessionId: string,
  presetIdInput: string | undefined,
  rawName: string,
  rawMime: string,
  bytes: Uint8Array,
  source: 'upload' | 'generated'
) {
  const mime = guessMime(rawName, rawMime)
  requireThat(mime.startsWith('image/'), 'invalid')
  requireThat(bytes.byteLength > 0 && bytes.byteLength <= MAX_FILE_BYTES, 'size')
  const dims = parseImageDimensions(bytes, mime)
  const preset =
    (presetIdInput ? coverPresetFor(presetIdInput) : undefined) ||
    inferCoverPreset(dims.width, dims.height)
  const coversDir = join(sessionFolder(c.ports.sessionsDir, brand, sessionId), 'covers')
  await mkdir(coversDir, { recursive: true, mode: 0o700 })
  const coverId = randomUUID()
  const name = sanitizeFileName(rawName)
  const storedName = `${preset.id}-${coverId.slice(0, 8)}-${name}`
  await writeFile(join(coversDir, storedName), bytes, { mode: 0o600 })
  const now = Date.now()
  // Replace an existing cover for the same preset so each preset holds the active cover cleanly.
  const previous = c.db
    .prepare(
      'SELECT id,stored_name AS storedName FROM content_session_covers WHERE brand=? AND session_id=? AND preset_id=?'
    )
    .all(brand, sessionId, preset.id) as Array<{ id: string; storedName: string }>
  for (const prev of previous) {
    c.db.prepare('DELETE FROM content_session_covers WHERE brand=? AND id=?').run(brand, prev.id)
    await rm(join(coversDir, prev.storedName), { force: true }).catch(() => {})
  }
  c.db
    .prepare(
      `INSERT INTO content_session_covers(id,session_id,brand,preset_id,name,stored_name,mime,size,width,height,source,created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
    )
    .run(
      coverId,
      sessionId,
      brand,
      preset.id,
      name,
      storedName,
      mime,
      bytes.byteLength,
      dims.width,
      dims.height,
      source,
      now
    )
  c.db
    .prepare('UPDATE content_sessions SET updated_at=? WHERE brand=? AND id=?')
    .run(now, brand, sessionId)
  return coverId
}

export async function stageSessionMedia(
  c: Context,
  brand: string,
  files: SessionFile[]
): Promise<string[]> {
  const assetIds: string[] = []
  for (const f of files.slice(0, 12)) {
    if (!PUBLISHABLE_MEDIA_MIMES.has(f.mime)) continue
    const handle = await open(f.path, 'r').catch(() => null)
    if (!handle) continue
    try {
      const info = await handle.stat()
      if (!info.isFile() || info.size <= 0 || info.size > MAX_FILE_BYTES) continue
      const bytes = Buffer.alloc(info.size)
      let pos = 0
      while (pos < info.size) {
        const { bytesRead } = await handle.read(bytes, pos, Math.min(1024 * 1024, info.size - pos), pos)
        if (bytesRead <= 0) break
        pos += bytesRead
      }
      if (pos !== info.size) continue
      const assetId = randomUUID()
      c.db.prepare('INSERT INTO assets VALUES(?,?,?,?,?)').run(assetId, brand, f.name, f.mime, bytes)
      assetIds.push(assetId)
    } finally {
      await handle.close()
    }
  }
  return assetIds
}

// Reads one session file or cover for reuse in the workspace library.
export async function readSessionMedia(file: { path: string; mime: string; name: string }) {
  if (!PUBLISHABLE_MEDIA_MIMES.has(file.mime)) return null
  const info = await stat(file.path).catch(() => null)
  if (!info?.isFile() || info.size <= 0 || info.size > MAX_FILE_BYTES) return null
  const bytes = await readFile(file.path).catch(() => null)
  return bytes && bytes.length === info.size ? { name: file.name, mime: file.mime, bytes } : null
}

export async function readSessionCopy(file: SessionFile) {
  if (!/\.(?:md|markdown|mdx|txt)$/i.test(file.name)) return ''
  const info = await stat(file.path).catch(() => null)
  if (!info?.isFile() || info.size > MAX_TEXT_PREVIEW_BYTES) return ''
  return ((await readFile(file.path, 'utf8').catch(() => '')) || '').trim()
}

async function ensureSessionRow(
  c: Context,
  brand: string,
  sessionId: string | undefined,
  engineKey: string | undefined,
  model: string | null,
  effort: string | null,
  fallbackTitle?: string
) {
  const now = Date.now()
  if (sessionId) {
    const existing = c.db
      .prepare('SELECT id,title,engine,model,effort FROM content_sessions WHERE brand=? AND id=?')
      .get(brand, sessionId) as
      | { id: string; title: string; engine: string; model: string | null; effort: string | null }
      | undefined
    requireThat(existing, 'forbidden')
    if (engineKey) {
      c.db
        .prepare(
          'UPDATE content_sessions SET engine=?,model=?,effort=?,updated_at=? WHERE brand=? AND id=?'
        )
        .run(engineKey, model, effort, now, brand, sessionId)
    }
    return {
      sessionId: existing.id,
      title: existing.title,
      isDefaultTitle: existing.title === 'Untitled chat' || existing.title === '未命名对话'
    }
  }
  const newId = randomUUID()
  const title = fallbackTitle || (c.locale === 'zh-CN' ? '未命名对话' : 'Untitled chat')
  c.db
    .prepare(
      'INSERT INTO content_sessions(id,brand,title,engine,model,effort,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)'
    )
    .run(newId, brand, title, engineKey || '', model, effort, now, now)
  await mkdir(join(sessionFolder(c.ports.sessionsDir, brand, newId), 'files'), {
    recursive: true,
    mode: 0o700
  })
  return { sessionId: newId, title, isDefaultTitle: true }
}

export const content = {
  'content.chatList': operation(z.strictObject(scope), async (c, a) => {
    const rows = c.db
      .prepare(
        `SELECT id,title,engine,model,effort,created_at AS createdAt,updated_at AS updatedAt
         FROM content_sessions WHERE brand=? ORDER BY updated_at DESC`
      )
      .all(a.brand) as Array<{
      id: string
      title: string
      engine: string
      model: string | null
      effort: string | null
      createdAt: number
      updatedAt: number
    }>
    return Promise.all(
      rows.map(async (row) => {
        const messages = listSessionMessages(c.db, a.brand, row.id)
        const fileCount = Number(
          (
            c.db
              .prepare('SELECT COUNT(*) AS n FROM content_session_files WHERE brand=? AND session_id=?')
              .get(a.brand, row.id) as { n: number }
          ).n
        )
        const coverCount = Number(
          (
            c.db
              .prepare('SELECT COUNT(*) AS n FROM content_session_covers WHERE brand=? AND session_id=?')
              .get(a.brand, row.id) as { n: number }
          ).n
        )
        const coverPreview = await readLatestCoverPreview(c.db, c.ports.sessionsDir, a.brand, row.id)
        return summarizeSessionRow(
          c.ports.sessionsDir,
          a.brand,
          row,
          messages,
          fileCount,
          coverCount,
          coverPreview
        )
      })
    )
  }),

  'content.chatCreate': operation(
    z.strictObject({
      ...scope,
      engine: engineId.optional().default('codex'),
      model: optionalModel,
      effort: optionalEffort,
      title: z.string().trim().max(120).optional()
    }),
    async (c, a) => {
      const model = a.model?.trim() || null
      const effort = a.effort?.trim().toLowerCase() || null
      const { sessionId } = await ensureSessionRow(
        c,
        a.brand,
        undefined,
        a.engine,
        model,
        effort,
        a.title?.trim()
      )
      await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, sessionId)
      c.changed()
      return readContentSession(c.db, c.ports.sessionsDir, a.brand, sessionId, true)
    }
  ),

  'content.chatRead': operation(z.strictObject({ ...scope, id }), (c, a) =>
    readContentSession(c.db, c.ports.sessionsDir, a.brand, a.id, true)
  ),

  'content.chatRename': operation(
    z.strictObject({ ...scope, id, title: z.string().trim().min(1).max(120) }),
    async (c, a) => {
      const now = Date.now()
      const res = c.db
        .prepare('UPDATE content_sessions SET title=?,updated_at=? WHERE brand=? AND id=?')
        .run(a.title, now, a.brand, a.id)
      requireThat(res.changes > 0, 'forbidden')
      await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, a.id)
      c.changed()
      return readContentSession(c.db, c.ports.sessionsDir, a.brand, a.id, true)
    }
  ),

  'content.chatDelete': operation(z.strictObject({ ...scope, id }), async (c, a) => {
    const res = c.db.prepare('DELETE FROM content_sessions WHERE brand=? AND id=?').run(a.brand, a.id)
    requireThat(res.changes > 0, 'forbidden')
    await rm(sessionFolder(c.ports.sessionsDir, a.brand, a.id), { recursive: true, force: true }).catch(
      () => {}
    )
    c.changed()
    return true
  }),

  'content.chatOpenFolder': operation(z.strictObject({ ...scope, id }), async (c, a) => {
    const detail = await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, a.id)
    await c.ports.openPath?.(detail.folderPath)
    return detail.folderPath
  }),

  'content.chatOpenFile': operation(
    z.strictObject({ ...scope, sessionId: id, fileId: id }),
    async (c, a) => {
      const row = c.db
        .prepare(
          'SELECT stored_name AS storedName FROM content_session_files WHERE brand=? AND session_id=? AND id=?'
        )
        .get(a.brand, a.sessionId, a.fileId) as { storedName: string } | undefined
      requireThat(row, 'forbidden')
      const filePath = join(
        sessionFolder(c.ports.sessionsDir, a.brand, a.sessionId),
        'files',
        row.storedName
      )
      await c.ports.openPath?.(filePath)
      return filePath
    }
  ),

  'content.chatAddCoverFiles': operation(
    z.strictObject({
      ...scope,
      sessionId: id,
      presetId: coverPresetId.optional()
    }),
    async (c, a) => {
      const existing = c.db
        .prepare('SELECT 1 FROM content_sessions WHERE brand=? AND id=?')
        .get(a.brand, a.sessionId)
      requireThat(existing, 'forbidden')
      const picked = (await c.ports.selectChatFiles?.()) ?? []
      if (!picked.length) return null
      let added = 0
      for (const filePath of picked) {
        const info = await stat(filePath).catch(() => null)
        if (!info?.isFile() || info.size <= 0 || info.size > MAX_FILE_BYTES) continue
        const name = sanitizeFileName(filePath)
        const mime = guessMime(name)
        if (!mime.startsWith('image/')) continue
        const bytes = await readFile(filePath).catch(() => null)
        if (!bytes) continue
        // When multiple covers are picked at once without an explicit preset, auto-infer each preset from resolution.
        const targetPreset = picked.length === 1 ? a.presetId : undefined
        await persistSessionCover(
          c,
          a.brand,
          a.sessionId,
          targetPreset,
          name,
          mime,
          new Uint8Array(bytes),
          'upload'
        )
        added++
      }
      if (!added) return null
      await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, a.sessionId)
      c.changed()
      return readContentSession(c.db, c.ports.sessionsDir, a.brand, a.sessionId, true)
    }
  ),

  'content.chatAddCoverBytes': operation(
    z.strictObject({
      ...scope,
      sessionId: id,
      presetId: coverPresetId.optional(),
      name: z.string().trim().min(1).max(200),
      mime: z.string().max(120).optional().default(''),
      bytes: z.instanceof(Uint8Array)
    }),
    async (c, a) => {
      const existing = c.db
        .prepare('SELECT 1 FROM content_sessions WHERE brand=? AND id=?')
        .get(a.brand, a.sessionId)
      requireThat(existing, 'forbidden')
      await persistSessionCover(c, a.brand, a.sessionId, a.presetId, a.name, a.mime, a.bytes, 'upload')
      await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, a.sessionId)
      c.changed()
      return readContentSession(c.db, c.ports.sessionsDir, a.brand, a.sessionId, true)
    }
  ),

  'content.chatPromoteCover': operation(
    z.strictObject({
      ...scope,
      sessionId: id,
      fileId: id,
      presetId: coverPresetId.optional()
    }),
    async (c, a) => {
      const row = c.db
        .prepare(
          'SELECT name,stored_name AS storedName,mime,source FROM content_session_files WHERE brand=? AND session_id=? AND id=?'
        )
        .get(a.brand, a.sessionId, a.fileId) as
        { name: string; storedName: string; mime: string; source: string } | undefined
      requireThat(row, 'forbidden')
      requireThat(row.mime.startsWith('image/'), 'invalid')
      const filePath = join(
        sessionFolder(c.ports.sessionsDir, a.brand, a.sessionId),
        'files',
        row.storedName
      )
      const bytes = await readFile(filePath)
      await persistSessionCover(
        c,
        a.brand,
        a.sessionId,
        a.presetId,
        row.name,
        row.mime,
        new Uint8Array(bytes),
        row.source === 'generated' ? 'generated' : 'upload'
      )
      await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, a.sessionId)
      c.changed()
      return readContentSession(c.db, c.ports.sessionsDir, a.brand, a.sessionId, true)
    }
  ),

  'content.chatGenerateCover': operation(
    z.strictObject({
      ...scope,
      sessionId: id,
      presetId: coverPresetId,
      engine: engineId,
      model: optionalModel,
      effort: optionalEffort,
      note: z.string().trim().max(2000).optional()
    }),
    async (c, a) => {
      const detail = await readContentSession(c.db, c.ports.sessionsDir, a.brand, a.sessionId, false)
      const preset = coverPresetFor(a.presetId)!
      const model = a.model?.trim() || null
      const requestedEffort = a.effort?.trim().toLowerCase() || null
      const effectiveEffort = a.engine === 'codex' ? 'low' : requestedEffort
      const e = await engine(c, a.brand, a.engine, model || undefined, effectiveEffort || undefined)
      const collected: AgentArtifact[] = []
      const substantialDraft = [...detail.messages]
        .reverse()
        .find((m) => m.role === 'assistant' && m.content.trim().length >= 180)
      const sourceText = (substantialDraft?.content || detail.latestMarkdown || detail.transcript).slice(
        0,
        4000
      )
      const prompt = [
        'This is a non-interactive single-pass cover image generation task. Do NOT ask clarifying questions, do NOT wait for user input, and do NOT inspect workspace files. If the session title and content differ, always follow the content below.',
        `Generate ONE high-impact social media cover image now for Target cover preset: ${preset.id} — ${preset.width}x${preset.height} (${preset.ratio}) for ${preset.use.en}.`,
        'Requirements:',
        `- Compose specifically for the ${preset.ratio} (${preset.width}x${preset.height}) frame with clear visual hierarchy and large readable headline typography.`,
        '- Call your image generation tool once immediately to produce a clean PNG/JPEG cover image (only if no image generation tool exists, output a standalone ```svg ... ``` graphic with exact viewBox="0 0 ' +
          preset.width +
          ' ' +
          preset.height +
          '"), then return a 1-sentence summary.',
        ...(a.note ? [`- Additional operator instruction: ${a.note}`] : []),
        '',
        `Session title: ${detail.session.title}`,
        'Content summary:',
        sourceText
      ].join('\n')
      const reply = (
        await e.ask(prompt, undefined, (art) => {
          if (art.mime.startsWith('image/')) collected.push(art)
        })
      ).trim()
      c.signal.throwIfAborted()
      requireThat(c.active === a.brand, 'forbidden')

      if (!collected.length) {
        const svgMatch = reply.match(/```svg\s*\n([\s\S]*?<svg[\s\S]*?<\/svg>[\s\S]*?)```/i)
        if (svgMatch?.[1]) {
          collected.push({
            name: `${preset.id}-cover.svg`,
            mime: 'image/svg+xml',
            bytes: new TextEncoder().encode(svgMatch[1].trim())
          })
        }
      }
      requireThat(collected.length > 0, 'agent-unavailable')
      const art = collected[0]
      await persistSessionCover(
        c,
        a.brand,
        a.sessionId,
        preset.id,
        art.name || `${preset.id}-cover.png`,
        art.mime,
        art.bytes,
        'generated'
      )
      await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, a.sessionId)
      c.changed()
      return readContentSession(c.db, c.ports.sessionsDir, a.brand, a.sessionId, true)
    }
  ),

  'content.chatRemoveCover': operation(
    z.strictObject({ ...scope, sessionId: id, coverId: id }),
    async (c, a) => {
      const row = c.db
        .prepare(
          'SELECT stored_name AS storedName FROM content_session_covers WHERE brand=? AND session_id=? AND id=?'
        )
        .get(a.brand, a.sessionId, a.coverId) as { storedName: string } | undefined
      requireThat(row, 'forbidden')
      c.db
        .prepare('DELETE FROM content_session_covers WHERE brand=? AND session_id=? AND id=?')
        .run(a.brand, a.sessionId, a.coverId)
      const filePath = join(
        sessionFolder(c.ports.sessionsDir, a.brand, a.sessionId),
        'covers',
        row.storedName
      )
      await rm(filePath, { force: true }).catch(() => {})
      c.db
        .prepare('UPDATE content_sessions SET updated_at=? WHERE brand=? AND id=?')
        .run(Date.now(), a.brand, a.sessionId)
      await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, a.sessionId)
      c.changed()
      return readContentSession(c.db, c.ports.sessionsDir, a.brand, a.sessionId, true)
    }
  ),

  'content.chatOpenCover': operation(
    z.strictObject({ ...scope, sessionId: id, coverId: id }),
    async (c, a) => {
      const row = c.db
        .prepare(
          'SELECT stored_name AS storedName FROM content_session_covers WHERE brand=? AND session_id=? AND id=?'
        )
        .get(a.brand, a.sessionId, a.coverId) as { storedName: string } | undefined
      requireThat(row, 'forbidden')
      const filePath = join(
        sessionFolder(c.ports.sessionsDir, a.brand, a.sessionId),
        'covers',
        row.storedName
      )
      await c.ports.openPath?.(filePath)
      return filePath
    }
  ),

  'content.chatAttachFiles': operation(
    z.strictObject({
      ...scope,
      sessionId: id.optional(),
      engine: engineId.optional(),
      model: optionalModel,
      effort: optionalEffort
    }),
    async (c, a) => {
      const picked = (await c.ports.selectChatFiles?.()) ?? []
      if (!picked.length) return null
      const model = a.model?.trim() || null
      const effort = a.effort?.trim().toLowerCase() || null
      const { sessionId } = await ensureSessionRow(c, a.brand, a.sessionId, a.engine, model, effort)
      const existingCount = Number(
        (
          c.db
            .prepare('SELECT COUNT(*) AS n FROM content_session_files WHERE brand=? AND session_id=?')
            .get(a.brand, sessionId) as { n: number }
        ).n
      )
      const filesDir = join(sessionFolder(c.ports.sessionsDir, a.brand, sessionId), 'files')
      await mkdir(filesDir, { recursive: true, mode: 0o700 })

      let added = 0
      for (const filePath of picked) {
        if (existingCount + added >= MAX_FILES_PER_SESSION) break
        const info = await stat(filePath).catch(() => null)
        if (!info?.isFile() || info.size <= 0 || info.size > MAX_FILE_BYTES) continue
        const fileId = randomUUID()
        const name = sanitizeFileName(filePath)
        const storedName = `${fileId.slice(0, 8)}-${name}`
        const dest = join(filesDir, storedName)
        await copyFile(filePath, dest)
        const mime = guessMime(name)
        const now = Date.now()
        c.db
          .prepare(
            `INSERT INTO content_session_files(id,session_id,brand,name,stored_name,mime,size,created_at)
             VALUES(?,?,?,?,?,?,?,?)`
          )
          .run(fileId, sessionId, a.brand, name, storedName, mime, info.size, now)
        added++
      }
      if (added > 0) {
        c.db
          .prepare('UPDATE content_sessions SET updated_at=? WHERE brand=? AND id=?')
          .run(Date.now(), a.brand, sessionId)
      }
      await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, sessionId)
      c.changed()
      return readContentSession(c.db, c.ports.sessionsDir, a.brand, sessionId, true)
    }
  ),

  'content.chatAttachBytes': operation(
    z.strictObject({
      ...scope,
      sessionId: id.optional(),
      engine: engineId.optional(),
      model: optionalModel,
      effort: optionalEffort,
      name: z.string().trim().min(1).max(200),
      mime: z.string().max(120).optional().default(''),
      bytes: z.instanceof(Uint8Array)
    }),
    async (c, a) => {
      requireThat(a.bytes.byteLength > 0 && a.bytes.byteLength <= MAX_FILE_BYTES, 'size')
      const model = a.model?.trim() || null
      const effort = a.effort?.trim().toLowerCase() || null
      const { sessionId } = await ensureSessionRow(c, a.brand, a.sessionId, a.engine, model, effort)
      const existingCount = Number(
        (
          c.db
            .prepare('SELECT COUNT(*) AS n FROM content_session_files WHERE brand=? AND session_id=?')
            .get(a.brand, sessionId) as { n: number }
        ).n
      )
      requireThat(existingCount < MAX_FILES_PER_SESSION, 'size')
      const filesDir = join(sessionFolder(c.ports.sessionsDir, a.brand, sessionId), 'files')
      await mkdir(filesDir, { recursive: true, mode: 0o700 })
      const fileId = randomUUID()
      const name = sanitizeFileName(a.name)
      const storedName = `${fileId.slice(0, 8)}-${name}`
      const dest = join(filesDir, storedName)
      await writeFile(dest, a.bytes, { mode: 0o600 })
      const mime = guessMime(name, a.mime)
      const now = Date.now()
      c.db
        .prepare(
          `INSERT INTO content_session_files(id,session_id,brand,name,stored_name,mime,size,created_at)
           VALUES(?,?,?,?,?,?,?,?)`
        )
        .run(fileId, sessionId, a.brand, name, storedName, mime, a.bytes.byteLength, now)
      c.db
        .prepare('UPDATE content_sessions SET updated_at=? WHERE brand=? AND id=?')
        .run(now, a.brand, sessionId)
      await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, sessionId)
      c.changed()
      return readContentSession(c.db, c.ports.sessionsDir, a.brand, sessionId, true)
    }
  ),

  'content.chatRemoveFile': operation(
    z.strictObject({ ...scope, sessionId: id, fileId: id }),
    async (c, a) => {
      const row = c.db
        .prepare(
          'SELECT stored_name AS storedName FROM content_session_files WHERE brand=? AND session_id=? AND id=?'
        )
        .get(a.brand, a.sessionId, a.fileId) as { storedName: string } | undefined
      requireThat(row, 'forbidden')
      c.db
        .prepare('DELETE FROM content_session_files WHERE brand=? AND session_id=? AND id=?')
        .run(a.brand, a.sessionId, a.fileId)
      const filePath = join(
        sessionFolder(c.ports.sessionsDir, a.brand, a.sessionId),
        'files',
        row.storedName
      )
      await rm(filePath, { force: true }).catch(() => {})
      c.db
        .prepare('UPDATE content_sessions SET updated_at=? WHERE brand=? AND id=?')
        .run(Date.now(), a.brand, a.sessionId)
      await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, a.sessionId)
      c.changed()
      return readContentSession(c.db, c.ports.sessionsDir, a.brand, a.sessionId, true)
    }
  ),

  'content.chatSend': operation(
    z.strictObject({
      ...scope,
      sessionId: id.optional(),
      engine: engineId,
      model: optionalModel,
      effort: optionalEffort,
      coverPresetId: coverPresetId.optional(),
      message: z.string().trim().min(1).max(80000)
    }),
    async (c, a) => {
      const model = a.model?.trim() || null
      const effort = a.effort?.trim().toLowerCase() || null
      const runEffort = a.coverPresetId && a.engine === 'codex' ? 'low' : effort
      const e = await engine(c, a.brand, a.engine, model || undefined, runEffort || undefined)
      const now = Date.now()
      const isNewSession = !a.sessionId
      const {
        sessionId,
        title: currentTitle,
        isDefaultTitle
      } = await ensureSessionRow(
        c,
        a.brand,
        a.sessionId,
        a.engine,
        model,
        effort,
        a.message.split('\n')[0].trim().slice(0, 80) || undefined
      )

      const userMsgId = randomUUID()
      c.db
        .prepare(
          `INSERT INTO content_messages(id,session_id,brand,role,content,engine,created_at)
           VALUES(?,?,?,'user',?,NULL,?)`
        )
        .run(userMsgId, sessionId, a.brand, a.message, now)
      await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, sessionId)
      c.changed()

      const prior = listSessionMessages(c.db, a.brand, sessionId)
      const collectedArtifacts: AgentArtifact[] = []
      let reply: string
      try {
        const files = listSessionFileRows(c.db, c.ports.sessionsDir, a.brand, sessionId)
        const folderPath = sessionFolder(c.ports.sessionsDir, a.brand, sessionId)
        const prompt = await buildChatPrompt(prior, files, folderPath, a.coverPresetId)
        reply = (
          await e.ask(prompt, undefined, (artifact) => {
            collectedArtifacts.push(artifact)
          })
        ).trim()
        c.signal.throwIfAborted()
        requireThat(c.active === a.brand, 'forbidden')
        requireThat(reply.length > 0, 'connection')
      } catch (err) {
        if (isNewSession) {
          c.db.prepare('DELETE FROM content_sessions WHERE brand=? AND id=?').run(a.brand, sessionId)
          await rm(sessionFolder(c.ports.sessionsDir, a.brand, sessionId), {
            recursive: true,
            force: true
          }).catch(() => {})
        } else {
          c.db
            .prepare('DELETE FROM content_messages WHERE brand=? AND session_id=? AND id=?')
            .run(a.brand, sessionId, userMsgId)
          await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, sessionId).catch(() => {})
        }
        c.changed()
        throw err
      }

      const doneAt = Date.now()
      const assistantMsgId = randomUUID()
      c.db
        .prepare(
          `INSERT INTO content_messages(id,session_id,brand,role,content,engine,created_at)
           VALUES(?,?,?,'assistant',?,?,?)`
        )
        .run(assistantMsgId, sessionId, a.brand, reply, a.engine, doneAt)

      // If no visual artifact was emitted directly by the agent, capture any inline fenced SVG graphic.
      if (!collectedArtifacts.some((art) => art.mime.startsWith('image/'))) {
        const svgRe = /```svg\s*\n([\s\S]*?<svg[\s\S]*?<\/svg>[\s\S]*?)```/gi
        let svgMatch: RegExpExecArray | null
        let svgIndex = 1
        while ((svgMatch = svgRe.exec(reply)) !== null && svgIndex <= 4) {
          const svg = svgMatch[1].trim()
          if (svg.length > 0 && svg.length <= MAX_FILE_BYTES) {
            collectedArtifacts.push({
              name: svgIndex === 1 ? 'graphic.svg' : `graphic-${svgIndex}.svg`,
              mime: 'image/svg+xml',
              bytes: new TextEncoder().encode(svg)
            })
            svgIndex++
          }
        }
      }

      if (collectedArtifacts.length > 0) {
        const existingCount = Number(
          (
            c.db
              .prepare('SELECT COUNT(*) AS n FROM content_session_files WHERE brand=? AND session_id=?')
              .get(a.brand, sessionId) as { n: number }
          ).n
        )
        const filesDir = join(sessionFolder(c.ports.sessionsDir, a.brand, sessionId), 'files')
        await mkdir(filesDir, { recursive: true, mode: 0o700 })
        let added = 0
        for (const art of collectedArtifacts) {
          if (existingCount + added >= MAX_FILES_PER_SESSION) break
          if (!art.bytes.byteLength || art.bytes.byteLength > MAX_FILE_BYTES) continue
          const fileId = randomUUID()
          const ext = extname(art.name || '') || (art.mime === 'image/svg+xml' ? '.svg' : '.png')
          const rawArtName =
            a.coverPresetId && art.mime.startsWith('image/') && !art.name.includes(a.coverPresetId)
              ? `${a.coverPresetId}-${art.name || `cover${ext}`}`
              : art.name || 'artifact'
          const name = sanitizeFileName(rawArtName)
          const storedName = `${fileId.slice(0, 8)}-${name}`
          await writeFile(join(filesDir, storedName), art.bytes, { mode: 0o600 })
          const mime = guessMime(name, art.mime)
          c.db
            .prepare(
              `INSERT INTO content_session_files(id,session_id,brand,name,stored_name,mime,size,message_id,source,created_at)
               VALUES(?,?,?,?,?,?,?,?,'generated',?)`
            )
            .run(
              fileId,
              sessionId,
              a.brand,
              name,
              storedName,
              mime,
              art.bytes.byteLength,
              assistantMsgId,
              doneAt + added
            )
          added++
        }
      }

      const firstUser = prior.find((m) => m.role === 'user')?.content || a.message
      const nextTitle = isDefaultTitle ? deriveChatTitle(firstUser, reply) : currentTitle
      c.db
        .prepare(
          'UPDATE content_sessions SET title=?,engine=?,model=?,effort=?,updated_at=? WHERE brand=? AND id=?'
        )
        .run(nextTitle, a.engine, model, effort, doneAt, a.brand, sessionId)
      await syncSessionDisk(c.db, c.ports.sessionsDir, a.brand, sessionId)
      c.changed()
      return readContentSession(c.db, c.ports.sessionsDir, a.brand, sessionId, true)
    },
    { timeoutMs: 600_000 }
  ),

  'content.chatExport': operation(z.strictObject({ ...scope, id }), async (c, a) => {
    const detail = await readContentSession(c.db, c.ports.sessionsDir, a.brand, a.id, false)
    requireThat(detail.messages.length > 0 || detail.files.length > 0)
    const staged = await stageSessionMedia(c, a.brand, detail.files)
    const docId = randomUUID()
    const now = Date.now()
    const body = detail.latestMarkdown || detail.transcript
    c.db.prepare('INSERT INTO documents VALUES(?,?,NULL,NULL)').run(docId, a.brand)
    c.db
      .prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?,NULL)')
      .run(a.brand, docId, 1, detail.session.title, body, now, JSON.stringify(staged))
    c.changed()
    return { id: docId, revision: 1 }
  })
}
