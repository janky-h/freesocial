import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { requireThat } from '../../main/runtime/core/storage'
import type { Invoke } from './ports'
import type { View } from './page'
import type { Observation } from './monitor'

// Fixed, read-only programs run against DSphere's inert DOM copy. The normal
// 48 KB observation often ends in the navigation menu or before the comments.
const published = `const doc = await page.dom()
const profiles = doc.querySelectorAll('[data-e2e="user-detail"]')
if (profiles.length !== 1) return null
const root = profiles[0]
const info = root.querySelector('[data-e2e="user-info"]')
if (!info) return null
const labels = [...info.querySelectorAll('span')].filter(el => !el.closest('[hidden],[aria-hidden="true"]')).map(el => el.textContent.trim()).filter(label => label.startsWith('抖音号')).slice(0,10)
const items = []
const list = root.querySelector('[data-e2e="user-post-list"]')
if (list && input.list && labels.some(label => label.replace(':','：').split('：')[1]?.trim() === input.expected)) {
  for (const a of list.querySelectorAll('a[href^="/video/"]')) {
    if (a.closest('[hidden],[aria-hidden="true"]') || a.textContent.includes('仅自己可见') || a.textContent.includes('私密作品')) continue
    const url = a.getAttribute('href')
    const topic = (a.querySelector('p')?.textContent || a.querySelector('img')?.getAttribute('alt') || '').trim().slice(0,400)
    const spans = [...a.querySelectorAll('span')].filter(s=>!s.closest('p') && s.textContent.trim())
    const views = spans.length === 1 ? spans[0].textContent.trim().slice(0,24) : ''
    if (!items.some(item=>item.url===url)) items.push({url,topic,views})
    if (items.length === 20) break
  }
}
return {labels,items}`
export const commentTextProgram = `const messageText = (node) => {
  if (node.nodeType === 3) return node.textContent
  if (node.nodeType !== 1 || node.matches('[hidden],[aria-hidden="true"],script,style')) return ''
  if (node.tagName === 'IMG') return node.getAttribute('alt') || ''
  return [...node.childNodes].map(messageText).join('')
}
`
const engagement = `const doc = await page.dom()
const roots = doc.querySelectorAll('[data-e2e="video-detail"]')
if (roots.length !== 1) return null
const root = roots[0]
const info = root.querySelectorAll('[data-e2e="detail-video-info"]')
if (info.length !== 1) return null
const id = info[0].getAttribute('data-e2e-aweme-id')
const player = root.querySelector('[data-e2e="player-container"]')
if (!player || !player.getAttribute('class').split(' ').includes('video_' + id)) return null
const counts = ['video-player-digg','feed-comment-icon','video-player-collect','video-player-share'].map(tag => {
  const controls = player.querySelectorAll('[data-e2e="' + tag + '"]')
  return controls.length === 1 ? controls[0].textContent.trim().slice(0,40) : ''
})
${commentTextProgram}
const comments = []
for (const row of root.querySelectorAll('[data-e2e="comment-list"] [data-e2e="comment-item"]')) {
  const header = row.querySelector('.comment-item-info-wrap')
  const name = header?.querySelector('[data-click-from="title"]')
  const message = header?.nextElementSibling
  const stamp = message?.nextElementSibling
  if (!name || !message || !stamp || !row.querySelector('.comment-item-stats-container')) continue
  const author = name.textContent.trim()
  const body = messageText(message).trim()
  const posted = stamp.textContent.trim().split('·')[0]
  const label = header.querySelector('[data-e2e="video-comment-more"] [id]')?.getAttribute('id') || ''
  if (author && body && body.length <= 4000) comments.push({author,body,posted,remoteId:label.startsWith('tooltip_') ? label.slice(8) : ''})
  if (comments.length === 20) break
}
return {id,counts,comments}`

const counter = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?[万亿千KMB]?\+?$/i
const profile = z.object({
  labels: z.array(z.string()).max(10),
  items: z
    .array(
      z.object({
        url: z.string().regex(/^\/video\/\d{1,24}$/),
        topic: z.string().max(400),
        views: z.string().max(24)
      })
    )
    .max(20)
})

export async function readDouyinProfile(
  run: Invoke,
  v: View,
  expected: string,
  list: boolean
): Promise<Observation> {
  const reply = z
    .object({ value: profile, final: z.object({ revision: z.string(), url: z.string() }) })
    .safeParse(
      await run('page.script', {
        pageContextId: v.pageContextId,
        source: published,
        input: { expected, list },
        description:
          'Verify the visible Douyin self profile and read only its requested published video links and play counts.'
      })
    )
  requireThat(reply.success, 'douyin-id-unavailable')
  const { value, final } = reply.data
  requireThat(final.url === v.url, 'stale')
  const ids = new Set(
    value.labels.flatMap((label) => /^抖音号\s*[:：]\s*([\w.-]{1,80})$/.exec(label)?.[1] ?? [])
  )
  requireThat(ids.size === 1, 'douyin-id-unavailable')
  requireThat(ids.has(expected), 'douyin-account-mismatch')
  const items = value.items.map(({ topic, url, views }) => ({
    topic,
    url,
    volume: '',
    ...(counter.test(views) ? { views } : {})
  }))
  return { revision: final.revision, items, comments: [], metrics: {}, partial: items.length === 20 }
}

const video = z.object({
  id: z.string().regex(/^\d{1,24}$/),
  counts: z.array(z.string().max(40)).length(4),
  comments: z
    .array(
      z.object({
        author: z.string().trim().min(1).max(256),
        body: z.string().trim().min(1).max(4000),
        posted: z.string().max(128),
        remoteId: z.string().max(128)
      })
    )
    .max(20)
})

const videoReply = z.object({
  value: video.nullable(),
  final: z.object({ revision: z.string().min(1), url: z.string() })
})

export async function readDouyinVideo(run: Invoke, v: View, signal?: AbortSignal): Promise<Observation> {
  const read = async () => {
    const reply = videoReply.safeParse(
      await run('page.script', {
        pageContextId: v.pageContextId,
        source: engagement,
        description:
          'Read this Douyin video’s visible engagement counts and up to 20 visible comments without interacting.'
      })
    )
    requireThat(reply.success, 'unsupported')
    const { value, final } = reply.data
    requireThat(
      final.url === v.url && (!value || v.url === 'https://www.douyin.com/video/' + value.id),
      'denied'
    )
    return reply.data
  }
  // The player and comment list can hydrate separately after page.wait.
  // Reread the same context, never navigate or combine revisions. Only wait
  // longer if a reported count still exceeds the number of visible comments.
  let snapshot = await read()
  for (const [attempt, wait] of [1200, 3000].entries()) {
    const best = snapshot.value
    const waitingForPlayer =
      !best || (!best.comments.length && !best.counts.some((n) => counter.test(n)))
    const missingComments =
      best && best.comments.length < Math.min(20, Number(best.counts[1].replaceAll(',', '')))
    if (!missingComments && !(attempt === 0 && waitingForPlayer)) break
    await delay(wait, undefined, { signal })
    const later = await read()
    if (later.value && (waitingForPlayer || later.value.comments.length > (best?.comments.length ?? 0)))
      snapshot = later
  }
  const { value, final } = snapshot
  requireThat(value, 'unsupported')
  const metrics: Record<string, number> = {},
    display: Record<string, string> = {}
  for (const [i, key] of ['likes', 'comments', 'saves', 'shares'].entries()) {
    const raw = value.counts[i]
    if (!counter.test(raw)) continue
    const exact = Number(raw.replaceAll(',', ''))
    if (Number.isSafeInteger(exact)) metrics[key] = exact
    else display[key] = raw
  }
  const comments = value.comments.map(({ remoteId, ...row }) =>
    /^\d{1,32}$/.test(remoteId) ? { ...row, remoteId } : row
  )
  // Douyin can render the full toolbar with no numerical values. Record the
  // verified visit as partial, without translating the labels into zeros.
  const unnumbered = ['赞', '抢首评', '收藏', '分享'].every((label, i) => value.counts[i] === label)
  requireThat(
    Object.keys(metrics).length || Object.keys(display).length || comments.length || unnumbered,
    'unsupported'
  )
  return {
    metrics,
    display,
    comments,
    items: [],
    revision: final.revision,
    partial:
      metrics.comments !== comments.length ||
      Object.keys(metrics).length + Object.keys(display).length < 4
  }
}
