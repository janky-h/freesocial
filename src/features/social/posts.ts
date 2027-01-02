import { activeBinding } from './binding'
import { z } from 'zod'
import type { Context } from '../../main/runtime/core/operation'
import { Issue, requireThat } from '../../main/runtime/core/storage'
import { listAccounts } from '../workspaces'
import { postPath, type Site } from './page'

type Post = {
  key: string
  account: string
  url: string
  title: string
  engine: string
  collectedComments: number | null
  verified: boolean
  syncedAt: number | null
  listingViews: string | null
  listingLikes: string | null
  observedAt: number | null
  partial: boolean
  metrics: Record<string, string | number>
}

function validPost(site: Site, url: string) {
  try {
    return url.length <= 1024 && postPath(site, url)
  } catch {
    return false
  }
}

export function discoveryLink(site: Site, raw: string) {
  const link = /^\/(?!\/)/.test(raw) ? site.origin + raw : raw
  return validPost(site, link) ? link : undefined
}

const listingCount = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?\s*[KMB万亿千]?\+?$/i
export function listingReading(
  site: Site,
  items: { topic: string; url?: string; volume: string }[],
  url: string
) {
  const matches = items.filter((item) => item.url && discoveryLink(site, item.url) === url)
  if (matches.length !== 1 || !listingCount.test(matches[0].volume.trim())) return undefined
  return { ...matches[0], url }
}

function counters(raw: string) {
  const { _display, ...metrics } = JSON.parse(raw)
  const result: Post['metrics'] = {}
  for (const [key, value] of Object.entries({ ..._display, ...metrics })) {
    if (!/^[a-z]{1,32}$/.test(key)) continue
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) result[key] = value
    if (typeof value === 'string' && /^[0-9][0-9., ]*[KMB万亿千]?\+?$/i.test(value)) result[key] = value
  }
  return result
}

const captured = z.array(
  z.object({
    author: z.string(),
    body: z.string(),
    posted: z.string(),
    remoteId: z.string().optional()
  })
)
type CapturedComment = z.infer<typeof captured>[number]

export function savedPostComments(
  c: Context,
  a: { brand: string; id: string; postUrl: string; instance: string; workId: string | null },
  keyOf: (row: CapturedComment) => string
) {
  // The inbox stores read flags per watch. Only the snapshots identify the
  // browser binding that actually observed each author and message.
  const samples = c.db.prepare(`
    SELECT w.id AS watch, s.at, d.captured_comments AS captured
    FROM watches w JOIN samples s ON s.watch=w.id JOIN watch_days d ON d.sample=s.id
    WHERE w.brand=? AND w.account=? AND w.kind='post' AND w.url=? AND s.url=w.url
      AND s.source='dsphere-agent' AND s.instance=? AND d.work_id=?
      AND d.captured_comments IS NOT NULL AND s.at<=? AND COALESCE((SELECT binding=? FROM sample_scope WHERE sample=s.id),1)
    ORDER BY s.at DESC, s.rowid DESC`)
  const status = c.db.prepare('SELECT seen FROM comments WHERE watch=? AND key=?')
  const keys = new Set<string>()
  const rows = []
  for (const sample of samples.iterate(
    a.brand,
    a.id,
    a.postUrl,
    a.instance,
    a.workId ?? '',
    Date.now(),
    activeBinding(c, a.brand, a.id)
  )) {
    const watch = String(sample.watch)
    for (const comment of captured.parse(JSON.parse(String(sample.captured)))) {
      const key = keyOf(comment)
      if (keys.has(key)) continue
      keys.add(key)
      const inbox = status.get(watch, key)
      rows.push({
        watch,
        key,
        author: comment.author,
        body: comment.body,
        posted: comment.posted,
        capturedAt: Number(sample.at),
        seen: inbox ? !!inbox.seen : null
      })
    }
  }
  return rows
}

// Read every discovery, including links that have fallen out of recent feed samples.
// A configured watch by itself is not evidence that a published post exists.
export function publishedPosts(
  c: Context,
  brand: string,
  resolve: (account: string) => { site: Site; binding: string },
  onlyAccount?: string
) {
  requireThat(c.active === brand, 'forbidden')
  const results: Post[] = []
  const samples = c.db.prepare(`
    SELECT w.kind, s.id, s.url, s.at, s.metrics, s.items, s.partial, s.engine, json_array_length(d.captured_comments) collected
    FROM watches w JOIN samples s ON s.watch=w.id JOIN watch_days d ON d.sample=s.id
    WHERE w.brand=? AND w.account=? AND w.kind IN ('account','post')
      AND s.instance=? AND d.work_id=? AND s.source='dsphere-agent' AND s.at<=? AND COALESCE((SELECT binding=? FROM sample_scope WHERE sample=s.id),1)
    ORDER BY s.at DESC, s.rowid DESC`)
  const receipts = c.db.prepare(`
    SELECT d.reference, d.engine, r.title, substr(r.body,1,180) AS excerpt
    FROM deliveries d JOIN revisions r ON r.brand=d.brand AND r.id=d.doc AND r.revision=d.revision
    WHERE d.brand=? AND d.account=? AND d.binding=? AND d.instance=?
      AND d.mode='publish' AND d.state='verified' AND d.reference IS NOT NULL AND d.evidence IS NOT NULL
    ORDER BY d.created DESC`)
  for (const account of listAccounts(c.db, brand)) {
    if ((onlyAccount && account.id !== onlyAccount) || !account.instance || account.pending) continue
    let current: ReturnType<typeof resolve>
    try {
      current = resolve(account.id)
    } catch (error) {
      if (error instanceof Issue && ['unsupported', 'invalid', 'denied'].includes(error.code)) continue
      throw error
    }
    const records = new Map<string, Post>()
    function record(url: string, key = url) {
      const saved = records.get(key)
      if (saved) return saved
      if (url && !validPost(current.site, url)) return
      if (!key) return
      const post: Post = {
        key,
        account: account.id,
        url,
        title: '',
        engine: '',
        collectedComments: null,
        verified: false,
        syncedAt: null,
        listingViews: null,
        listingLikes: null,
        observedAt: null,
        partial: false,
        metrics: {}
      }
      records.set(key, post)
      return post
    }
    for (const row of samples.iterate(
      brand,
      account.id,
      account.instance,
      account.workId ?? '',
      Date.now(),
      current.binding
    )) {
      if (row.kind === 'post') {
        const post = record(String(row.url))
        if (!post || post.observedAt !== null) continue
        post.engine ||= String(row.engine)
        post.collectedComments = row.collected === null ? null : Number(row.collected)
        post.observedAt = Number(row.at)
        post.partial = !!row.partial
        post.metrics = counters(String(row.metrics))
      } else {
        const items = JSON.parse(String(row.items))
        if (!Array.isArray(items)) continue
        for (const [index, item] of items.entries()) {
          if (!item || typeof item !== 'object') continue
          // Titles are not unique. Keep unlinked observations separate and read-only.
          const unlinked = !item.url && typeof item.topic === 'string' && !!item.topic.trim()
          const link = typeof item.url === 'string' ? discoveryLink(current.site, item.url) : undefined
          if (!unlinked && !link) continue
          const post = unlinked ? record('', row.id + ':' + index) : record(link!)
          if (!post) continue
          if (!post.title && typeof item.topic === 'string' && item.topic !== item.url)
            post.title = item.topic.trim()
          if (post.syncedAt !== null) continue
          post.engine ||= String(row.engine)
          post.syncedAt = Number(row.at)
          if (typeof item.views === 'string' && listingCount.test(item.views.trim()))
            post.listingViews = item.views.trim()
          if (typeof item.volume === 'string' && listingCount.test(item.volume.trim()))
            post.listingLikes = item.volume.trim()
        }
      }
    }
    for (const row of receipts.iterate(brand, account.id, current.binding, account.instance)) {
      const post = record(String(row.reference))
      if (!post || post.verified) continue
      post.engine ||= String(row.engine)
      post.verified = true
      post.title ||= String(row.title).trim() || String(row.excerpt).trim()
    }
    for (const post of records.values()) results.push(post)
  }
  return results
}
