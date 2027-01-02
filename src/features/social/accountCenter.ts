import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Context } from '../../main/runtime/core/operation'
import { requireThat, transaction } from '../../main/runtime/core/storage'
import { centerPreset, validCenterUrl } from '../../shared/accountCenter'
import { platforms } from '../../shared/catalog'
import { listAccounts } from '../workspaces'
import type { Link } from './index'
import { checkWorkAccess } from './openAccount'
import { attr, elements, text, tryDocument, view, type View } from './page'

function defaultAddress(platform: string) {
  return centerPreset(platform) || platforms.find((p) => p.id === platform)?.home
}
export function centerAddress(c: Context, brand: string, id: string, platform: string) {
  requireThat(c.active === brand, 'forbidden')
  const saved = c.db.prepare('SELECT url FROM account_pages WHERE brand=? AND id=?').get(brand, id)
  const address = saved?.url ?? defaultAddress(platform)
  requireThat(typeof address === 'string' && validCenterUrl(platform, address), 'unsupported')
  return address
}

// Preserve displayed units. A rounded counter must never become an exact integer.
const counter = z
  .string()
  .max(24)
  .regex(/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?[万亿KMB]?\+?$/i)
  .nullable()
const profile = z.object({
  name: z.string().min(1).max(100).nullable(),
  publicId: z.string().min(1).max(80),
  followers: counter,
  following: counter,
  likes: counter,
  posts: counter
})
function douyinProfile(v: View) {
  const tree = tryDocument(v)
  // Restrict the parser to rendered text, never script data or hidden templates.
  for (const parent of tree) {
    parent.childNodes = parent.childNodes.filter((child) => {
      if (!('tagName' in child)) return true
      return (
        !['script', 'style', 'noscript', 'template', 'svg'].includes(child.tagName) &&
        !child.attrs.some((a) => a.name === 'hidden') &&
        attr(child, 'aria-hidden') !== 'true' &&
        !/(display:\s*none|visibility:\s*hidden)/i.test(attr(child, 'style'))
      )
    })
  }
  const body = tree.find((n) => n.tagName === 'body')
  const nodes = body ? elements(body) : []
  const title =
    nodes.find((n) => attr(n, 'data-e2e') === 'user-title') ?? nodes.find((n) => n.tagName === 'h1')
  const content = (body ? text(body) : v.semanticText)?.replace(/\s+/g, ' ').slice(0, 5000)
  requireThat(content, 'unsupported')
  const identity = /抖音号\s*[:：]\s*([\w.-]{1,80})(?=\s|$)/u.exec(content)
  requireThat(identity, 'unsupported')
  const header = content.slice(Math.max(0, identity.index - 200), identity.index)
  const section = content.slice(identity.index, identity.index + 650)
  function count(area: string, label: string) {
    const matches = area.matchAll(
      new RegExp(label + '\\s*[:：]?\\s*(\\d[\\d,]*(?:\\.\\d+)?(?:万|亿|[KMB])?\\+?)(?![\\w.,])', 'gi')
    )
    return Array.from(matches).at(-1)?.[1] ?? null
  }
  const followers = count(header, '粉丝'),
    following = count(header, '关注'),
    likes = count(header, '获赞')
  requireThat(followers || following || likes, 'unsupported')
  const parsed = profile.safeParse({
    name: title ? text(title).trim() || null : null,
    publicId: identity[1],
    followers,
    following,
    likes,
    posts: count(section.split(/私密作品|批量管理|搜索该用户/)[0], '作品')
  })
  requireThat(parsed.success, 'unsupported')
  return parsed.data
}

function checkPage(raw: unknown, l: Link, initial: boolean) {
  const parsed = view.safeParse(raw)
  requireThat(parsed.success && URL.canParse(parsed.data.url), 'unsupported')
  const v = parsed.data
  const url = new URL(v.url)
  requireThat(
    url.origin === 'https://www.douyin.com' &&
      url.pathname === '/user/self' &&
      v.rendered !== false &&
      (!v.authentication || v.authentication.status === 'no-wall'),
    'denied'
  )
  if (l.accountId) {
    if (initial || v.accountId !== undefined) requireThat(v.accountId === l.accountId, 'denied')
    if (initial || v.accountSite !== undefined) requireThat(v.accountSite === 'own', 'denied')
  } else requireThat(!v.accountId, 'denied')
  return v
}

// Both views must resolve the same binding and URL. Reuse one indexed lookup per roster.
function profiles(c: Context, brand: string, accepted: boolean, id?: string) {
  requireThat(c.active === brand, 'forbidden')
  const accounts = listAccounts(c.db, brand).filter((a) => !id || a.id === id)
  if (id) requireThat(accounts.length, 'stale')
  const query = c.db.prepare(`SELECT sample,observed_at,details FROM account_profiles
    WHERE brand=? AND id=? AND instance=? AND work_id=? AND url=? AND accepted=?
    ORDER BY observed_at DESC,rowid DESC LIMIT 1`)
  return accounts.flatMap((a) => {
    if (!a.instance || a.pending) return []
    const url = a.centerUrl ?? defaultAddress(a.platform)
    if (!url || !validCenterUrl(a.platform, url)) return []
    const row = query.get(brand, a.id, a.instance, a.workId || '', url, Number(accepted))
    if (!row) return []
    return [
      {
        accountId: a.id,
        profile: {
          sample: String(row.sample),
          observedAt: Number(row.observed_at),
          details: profile.parse(JSON.parse(String(row.details)))
        }
      }
    ]
  })
}
export function savedProfiles(c: Context, brand: string) {
  return profiles(c, brand, true).sort((a, b) => b.profile.observedAt - a.profile.observedAt)
}
function latest(c: Context, brand: string, id: string, accepted: boolean) {
  return profiles(c, brand, accepted, id).at(0)?.profile ?? null
}

export function readProfile(c: Context, brand: string, id: string) {
  return latest(c, brand, id, true)
}

export async function captureProfile(
  c: Context,
  brand: string,
  id: string,
  l: Link,
  recheck: () => void,
  address: string
) {
  requireThat(l.platform === 'douyin' && address === centerPreset('douyin'), 'unsupported')
  await checkWorkAccess(c, l)
  recheck()
  const observation = await c.ports.session(c.signal, l.instance, async (run) => {
    recheck()
    const raw = await run('page.open', {
      url: address,
      ...(l.accountId ? { accountId: l.accountId } : { sessionGroup: 'default' }),
      waitUntil: 'settled',
      taskSpeed: 'fast',
      taskDescription:
        'Read the visible Douyin self-profile and account totals without changing anything.'
    })
    const { pageContextId } = z.object({ pageContextId: z.string().min(1) }).parse(raw)
    let success = false
    try {
      checkPage(raw, l, true)
      recheck()
      const observed = checkPage(
        await run('page.observe', { pageContextId, observationMode: 'dom' }),
        l,
        false
      )
      requireThat(observed.pageContextId === pageContextId, 'stale')
      const details = douyinProfile(observed)
      success = true
      return { details, revision: observed.revision, time: Date.now() }
    } finally {
      await run('agent.work.finish', {
        pageContextId,
        status: success ? 'succeeded' : 'failed',
        ...(!success ? { reason: 'other' } : {}),
        keep: []
      })
    }
  })
  recheck()
  const sample = randomUUID()
  transaction(c.db, () => {
    c.db.prepare('DELETE FROM account_profiles WHERE brand=? AND id=? AND accepted=0').run(brand, id)
    c.db
      .prepare(
        `INSERT INTO account_profiles(brand,id,sample,instance,work_id,source,url,revision,observed_at,details)
      VALUES(?,?,?,?,?,'dsphere-agent',?,?,?,?)`
      )
      .run(
        brand,
        id,
        sample,
        l.instance,
        l.accountId,
        address,
        observation.revision,
        observation.time,
        JSON.stringify(observation.details)
      )
  })
  const result = latest(c, brand, id, false)
  requireThat(result?.sample === sample, 'stale')
  return result
}

export function reviewProfile(c: Context, brand: string, id: string, sample: string, accept: boolean) {
  requireThat(c.active === brand, 'forbidden')
  if (accept) {
    requireThat(latest(c, brand, id, false)?.sample === sample, 'stale')
    c.db
      .prepare('UPDATE account_profiles SET accepted=1 WHERE brand=? AND id=? AND sample=?')
      .run(brand, id, sample)
    c.changed()
  } else {
    c.db
      .prepare('DELETE FROM account_profiles WHERE brand=? AND id=? AND sample=? AND accepted=0')
      .run(brand, id, sample)
  }
  return readProfile(c, brand, id)
}
