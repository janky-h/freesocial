import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Context } from '../../main/runtime/core/operation'
import { requireThat } from '../../main/runtime/core/storage'
import {
  buildSessionPublishTranscript,
  readContentSession,
  readSessionCopy,
  readSessionMedia,
  resolveSessionArtifactSelection
} from '../content'
import { MAX_BODY } from './store'

export function leadingHeading(md: string) {
  const match = md.trim().match(/^#{1,2}[ \t]+(.+?)[ \t]*#*[ \t]*(?:\n|$)/)
  if (!match) return { heading: '', rest: md }
  return { heading: plainText(match[1]), rest: md.trim().slice(match[0].length) }
}

// The publisher types copy verbatim, so chat Markdown becomes plain text before review.
export function plainText(md: string) {
  return md
    .replace(/\r\n/g, '\n')
    .replace(/^[ \t]*```[^\n]*$/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/!\[\[[^\]]*\]\]/g, '')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_, label, url) =>
      label === url ? url : `${label} (${url})`
    )
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]{0,3}>[ \t]?/gm, '')
    .replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, '')
    .replace(/^([ \t]*)[*+][ \t]+/gm, '$1- ')
    .replace(/(\*\*|~~)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(^|[\s(（])\*(?=[^\s*])([^*\n]+?)(?<=\S)\*(?=$|[\s).,!?:;，。！？）])/gm, '$1$2')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

type Media = NonNullable<Awaited<ReturnType<typeof readSessionMedia>>>

export async function readSource(
  c: Context,
  brand: string,
  sessionId: string,
  artifactIds: string[] | undefined,
  coverIds: string[]
) {
  const session = await readContentSession(c.db, c.ports.sessionsDir, brand, sessionId, false)
  requireThat(session.messages.length > 0 || session.files.length > 0, 'empty')
  const selection = resolveSessionArtifactSelection(session, artifactIds)
  const covers = new Map<string, Media>()
  for (const coverId of new Set(coverIds)) {
    const cover = session.covers.find((cv) => cv.id === coverId)
    requireThat(cover, 'forbidden')
    const media = await readSessionMedia(cover)
    requireThat(media, 'unsupported')
    covers.set(coverId, media)
  }
  const media: Media[] = []
  for (const file of selection.files) {
    if (media.length >= 12) break
    const item = await readSessionMedia(file)
    if (item) media.push(item)
  }

  const chosen = new Set(artifactIds ?? [])
  const whole = chosen.size === 0 || chosen.has('transcript')
  const picked = session.messages
    .filter((m) => m.role === 'assistant' && chosen.has('draft:' + m.id))
    .map((m) => m.content.trim())
  const fileCopy = (await Promise.all(selection.files.map(readSessionCopy))).filter(Boolean)
  const latest = [...session.messages].reverse().find((m) => m.role === 'assistant')?.content ?? ''
  // Without an explicit draft, start from the latest reply. The operator reviews it before approval.
  const copy = picked.length ? picked.join('\n\n') : whole ? latest : fileCopy.join('\n\n') || latest
  const brief = whole
    ? (await buildSessionPublishTranscript(session)).slice(-MAX_BODY)
    : [...picked, ...fileCopy].join('\n\n').slice(0, MAX_BODY) || copy.slice(0, MAX_BODY)
  const { heading, rest } = leadingHeading(copy)
  return {
    title: (heading || session.session.title).trim().slice(0, 160) || 'Untitled',
    brief,
    heading,
    body: plainText(rest) || plainText(copy),
    fullBody: plainText(copy),
    media,
    covers
  }
}

export function storeMedia(db: DatabaseSync, brand: string, media: Media) {
  const existing = db
    .prepare('SELECT id,mime FROM assets WHERE brand=? AND mime=? AND length(bytes)=? AND bytes=?')
    .get(brand, media.mime, media.bytes.length, media.bytes) as { id: string; mime: string } | undefined
  if (existing) return existing
  const id = randomUUID()
  db.prepare('INSERT INTO assets VALUES(?,?,?,?,?)').run(id, brand, media.name, media.mime, media.bytes)
  return { id, mime: media.mime }
}
