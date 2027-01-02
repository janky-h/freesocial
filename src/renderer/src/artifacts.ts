import type { Output } from '../../shared/api'

export type ChatDetail = Output<'content.chatRead'>
export type SessionFileItem = ChatDetail['files'][number]

export type SessionArtifact = {
  id: string
  kind: 'image' | 'html' | 'markdown' | 'code' | 'file'
  title: string
  badge: string
  meta: string
  createdAt: number
  file?: SessionFileItem
  body?: string
}

export function formatArtifactSize(bytes: number) {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  return Math.max(1, Math.round(bytes / 1024)) + ' KB'
}

export function extractMarkdownHeading(md: string) {
  const heading = md
    .match(/^#{1,2}\s+(.+)$/m)?.[1]
    ?.replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    .replace(/[*_`~]/g, '')
    .trim()
  return heading && heading.length >= 2 ? heading.slice(0, 80) : ''
}

export function fileArtifactKind(f: SessionFileItem): SessionArtifact['kind'] {
  if (f.mime.startsWith('image/')) return 'image'
  if (f.mime === 'text/html' || /\.html?$/i.test(f.name)) return 'html'
  if (f.mime === 'text/markdown' || /\.(?:md|markdown|mdx)$/i.test(f.name)) return 'markdown'
  if (f.textContent !== undefined) return 'code'
  return 'file'
}

export function buildSessionArtifacts(
  detail: ChatDetail | null,
  locale: string,
  t: (en: string, zh: string) => string
): SessionArtifact[] {
  if (!detail) return []
  const items: SessionArtifact[] = []
  const filesByMessage = new Map<string, SessionFileItem[]>()
  for (const f of detail.files) {
    if (!f.messageId) continue
    const list = filesByMessage.get(f.messageId) || []
    list.push(f)
    filesByMessage.set(f.messageId, list)
  }

  for (const f of [...detail.files].reverse()) {
    items.push({
      id: 'file:' + f.id,
      kind: fileArtifactKind(f),
      title: f.name,
      badge: f.source === 'generated' ? t('Generated', '已生成') : t('Attached', '已附加'),
      meta: formatArtifactSize(f.size),
      createdAt: f.createdAt,
      file: f,
      body: f.textContent
    })
  }

  const assistantMsgs = detail.messages.filter((m) => m.role === 'assistant')
  let draftNum = 0
  const draftArtifacts: SessionArtifact[] = []
  for (const m of assistantMsgs) {
    const hasGeneratedVisual = (filesByMessage.get(m.id) || []).some((f) => f.mime.startsWith('image/'))
    const heading = extractMarkdownHeading(m.content)
    const isSubstantial =
      !!heading || m.content.trim().length >= 180 || (!hasGeneratedVisual && assistantMsgs.length === 1)
    if (!isSubstantial) continue
    draftNum++
    draftArtifacts.push({
      id: 'draft:' + m.id,
      kind: 'markdown',
      title: heading || t(`Draft ${draftNum}`, `草稿 ${draftNum}`),
      badge: t('Markdown', 'Markdown'),
      meta: new Date(m.createdAt).toLocaleTimeString(locale || 'en'),
      createdAt: m.createdAt,
      body: m.content
    })
  }
  items.push(...draftArtifacts.reverse())

  if (detail.messages.length > 0 && detail.transcript) {
    items.push({
      id: 'transcript',
      kind: 'markdown',
      title: 'transcript.md',
      badge: t('Transcript', '完整记录'),
      meta: `${detail.messages.length} ${t('turns', '条消息')}`,
      createdAt: detail.session.updatedAt,
      body: detail.transcript
    })
  }
  return items
}

export function defaultPublishArtifactIds(artifacts: SessionArtifact[]): string[] {
  if (!artifacts.length) return []
  const picked: string[] = []
  for (const a of artifacts) {
    if (a.file) picked.push(a.id)
  }
  const latestDraft = artifacts.find((a) => a.id.startsWith('draft:'))
  if (latestDraft) picked.push(latestDraft.id)
  else if (!picked.length) {
    const transcript = artifacts.find((a) => a.id === 'transcript')
    if (transcript) picked.push(transcript.id)
  }
  return picked
}
