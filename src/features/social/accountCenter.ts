import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { SessionStatus } from '../../shared/types'
import type { Context } from '../../main/runtime/core/operation'
import { Issue, requireThat, transaction } from '../../main/runtime/core/storage'
import { centerPreset, validCenterUrl, type SyncStep } from '../../shared/accountCenter'
import { platforms } from '../../shared/catalog'
import { listAccounts } from '../workspaces'
import type { Link } from './index'
import { startSyncPreview, type ReportPreview } from './openPreview'
import { readDouyinProfile } from './douyinPosts'
import type { Invoke } from './ports'
import { checkWorkAccess } from './openAccount'
import { attr, elements, text, tryDocument, view, type View } from './page'
import {
  PAGE_FRESHNESS_TTL_MS,
  clearPageFreshness,
  findReusablePage,
  needsReactiveReload,
  recordPageLoaded,
  reloadReusedPage,
  shouldReloadReusedPage
} from './pageReuse'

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
export const profileDetails = z.object({
  name: z.string().min(1).max(100).nullable(),
  publicId: z.string().min(1).max(80),
  followers: counter,
  following: counter,
  likes: counter,
  posts: counter
})
function stripHidden(v: View) {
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
  const content = (body ? text(body) : v.semanticText)?.replace(/\s+/g, ' ').slice(0, 6000)
  return { nodes, content }
}

const NUMBER_TOKEN = '(\\d[\\d,]*(?:\\.\\d+)?(?:万|亿|[KMB])?\\+?)'

function douyinIdentity(content: string) {
  // A caption or a video title below the profile tabs is not identity evidence.
  const header = content.split(/作品\s*\d|私密作品|批量管理|搜索你发布的作品/, 1)[0]
  const matches = Array.from(header.matchAll(/抖音号\s*[:：]\s*([\w.-]{1,80})(?=\s|$)/gu))
  if (new Set(matches.map((match) => match[1])).size !== 1) return
  return matches[0]
}

function douyinProfile(v: View) {
  const rendered = stripHidden(v)
  const profile = rendered.nodes.find((n) => attr(n, 'data-e2e') === 'user-detail')
  const nodes = profile ? elements(profile) : rendered.nodes
  const content = profile ? text(profile).slice(0, 6000) : rendered.content
  const title =
    nodes.find((n) => attr(n, 'data-e2e') === 'user-title') ?? nodes.find((n) => n.tagName === 'h1')
  requireThat(content, 'unsupported')
  const identity = douyinIdentity(content)
  requireThat(identity, 'unsupported')
  const header = content.slice(Math.max(0, identity.index - 200), identity.index)
  const section = content.slice(identity.index, identity.index + 650)
  function count(area: string, label: string) {
    const matches = area.matchAll(
      new RegExp(label + '\\s*[:：]?\\s*' + NUMBER_TOKEN + '(?![\\w.,])', 'gi')
    )
    return Array.from(matches).at(-1)?.[1] ?? null
  }
  const followers = count(header, '粉丝'),
    following = count(header, '关注'),
    likes = count(header, '获赞')
  requireThat(followers || following || likes, 'unsupported')
  const parsed = profileDetails.safeParse({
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

function matchCounter(nodes: ReturnType<typeof elements>, content: string, labels: string[]) {
  const shortTexts = nodes
    .map((n) => text(n).replace(/\s+/g, ' ').trim())
    .filter((s) => s.length > 0 && s.length <= 64)
  for (const label of labels) {
    const exactBefore = new RegExp('^' + label + '\\s*[:：]?\\s*' + NUMBER_TOKEN + '$', 'iu')
    const exactAfter = new RegExp('^' + NUMBER_TOKEN + '\\s*' + label + '$', 'iu')
    for (const s of shortTexts) {
      const m = exactBefore.exec(s) ?? exactAfter.exec(s)
      if (m?.[1]) return m[1]
    }
  }
  for (const label of labels) {
    const colonBefore = new RegExp(
      '(?<![\\p{L}\\d])' + label + '(?![\\p{L}])\\s*[:：]\\s*' + NUMBER_TOKEN + '(?![\\w.,])',
      'iu'
    ).exec(content)
    if (colonBefore?.[1]) return colonBefore[1]
    const before = new RegExp(
      '(?<![\\p{L}\\d])' + label + '(?![\\p{L}])\\s+' + NUMBER_TOKEN + '(?![\\w.,])',
      'iu'
    ).exec(content)
    if (before?.[1]) return before[1]
  }
  return null
}

function genericPlatformProfile(v: View, l: Link) {
  const { nodes, content } = stripHidden(v)
  requireThat(content, 'unsupported')
  const titleNode =
    nodes.find((n) => n.tagName === 'h1') ??
    nodes.find((n) => /nickname|account[_-]?name|user[_-]?name/i.test(attr(n, 'class')))
  const name = titleNode ? text(titleNode).replace(/\s+/g, ' ').trim().slice(0, 100) || null : null

  const idMatch =
    /(?:微信号|原始\s*ID|小红书号|快手号|UID|ID)\s*[:：]\s*([\w.-]{1,80})(?=\s|$)/iu.exec(content) ??
    /(?:^|\s)@([a-zA-Z0-9_.-]{2,40})(?=\s|$)/.exec(content)
  const fallbackId = (l.handle || l.label || l.platform).trim().slice(0, 80)
  const publicId = idMatch?.[1] || fallbackId

  const followers = matchCounter(nodes, content, [
    '总用户数',
    '粉丝数',
    '粉丝',
    '关注者',
    '订阅数',
    '订阅者',
    'Followers',
    'Subscribers'
  ])
  const following = matchCounter(nodes, content, ['关注数', '正在关注', '关注', 'Following'])
  const likes = matchCounter(nodes, content, [
    '获赞与收藏',
    '获赞',
    '点赞数',
    '点赞',
    '赞同',
    '昨日阅读',
    '总阅读',
    '阅读数',
    'Likes'
  ])
  const posts = matchCounter(nodes, content, [
    '已群发',
    '作品数',
    '作品',
    '笔记数',
    '笔记',
    '稿件',
    '投稿',
    '文章',
    '回答',
    'Posts',
    'Videos',
    'Articles'
  ])

  requireThat(followers || following || likes || posts, 'unsupported')
  const parsed = profileDetails.safeParse({
    name,
    publicId,
    followers,
    following,
    likes,
    posts
  })
  requireThat(parsed.success, 'unsupported')
  return { details: parsed.data, observedIdentity: !!idMatch?.[1] }
}

function profileLocation(value: string, l: Link, address: string) {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  const expectedOrigin = new URL(address).origin
  const loginPath =
    /(?:^|\/)(?:login|loginpage|signin|sign-in|oauth|authorize|passport)(?:\/|$|\.)/i.test(url.pathname)
  const validPath = l.platform === 'douyin' ? url.pathname === '/user/self' : !loginPath
  return url.origin === expectedOrigin && validPath
}

function checkPage(raw: unknown, l: Link, initial: boolean, address: string) {
  const parsed = view.safeParse(raw)
  requireThat(parsed.success && URL.canParse(parsed.data.url), 'unsupported')
  const v = parsed.data
  requireThat(
    profileLocation(v.url, l, address) &&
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
          details: profileDetails.parse(JSON.parse(String(row.details)))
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

// Account sync stages profile data. Post sync only needs an identity check on the
// same verified page and must leave accepted and pending profile samples alone.
async function readCenterPage<T>(
  c: Context,
  l: Link,
  recheck: () => void,
  address: string,
  inspect: (observed: View, run: Invoke) => Promise<T>,
  preview?: ReportPreview,
  report?: (step: SyncStep) => void
) {
  const preset = centerPreset(l.platform)
  requireThat(!!preset && address === preset, 'unsupported')
  if (l.accountId) report?.('access')
  await checkWorkAccess(c, l)
  recheck()
  const platformName = platforms.find((p) => p.id === l.platform)?.name.en ?? l.platform
  report?.('open')
  return c.ports.session(c.signal, l.instance, async (run) => {
    recheck()
    const allowed = (url: string) => profileLocation(url, l, address)
    const taskDescription = `Read the visible ${platformName} account center profile and account totals without changing anything.`
    let raw: unknown
    let reused = false
    let reusedObserved: View | undefined
    const candidate = await findReusablePage(run, {
      accountId: l.accountId || undefined,
      matchUrl: allowed
    })
    if (candidate) {
      let reloaded = false
      if (
        shouldReloadReusedPage(candidate.pageContextId, candidate.url, {
          mode: 'ttl',
          ttlMs: PAGE_FRESHNESS_TTL_MS.account
        })
      ) {
        reloaded = await reloadReusedPage(
          run,
          candidate.pageContextId,
          taskDescription,
          candidate.url,
          true
        )
      }
      const probeCheck = async () => {
        const probe = await run('page.observe', {
          pageContextId: candidate.pageContextId,
          observationMode: 'dom'
        }).catch(() => null)
        try {
          const checked = checkPage(probe, l, false, address)
          if (
            checked.pageContextId === candidate.pageContextId &&
            checked.accountSite !== 'other' &&
            !needsReactiveReload(checked, false)
          ) {
            return checked
          }
        } catch {
          // Fall through to reactive reload or page.open fallback.
        }
        return null
      }
      let checked = await probeCheck()
      if (!checked && !reloaded) {
        reloaded = await reloadReusedPage(
          run,
          candidate.pageContextId,
          taskDescription,
          candidate.url,
          true
        )
        if (reloaded) checked = await probeCheck()
      }
      if (checked) {
        reused = true
        reusedObserved = checked
        raw = checked
      }
    }
    if (!reused) {
      raw = await run('page.open', {
        url: address,
        ...(l.accountId ? { accountId: l.accountId } : { sessionGroup: 'default' }),
        ...(preview ? {} : { waitUntil: 'settled' }),
        taskSpeed: 'fast',
        taskDescription
      })
    }
    const { pageContextId } = z.object({ pageContextId: z.string().min(1) }).parse(raw)
    if (!reused) {
      const parsedOpen = view.partial().safeParse(raw)
      recordPageLoaded(
        pageContextId,
        parsedOpen.success && parsedOpen.data.url ? parsedOpen.data.url : address,
        parsedOpen.success ? parsedOpen.data.revision : undefined
      )
    }
    let success = false
    let keepTab = true
    let finishPreview: ReturnType<typeof startSyncPreview> | undefined
    try {
      recheck()
      if (preview) {
        // Request the tab before settlement so slow loads are visible. Only the verified
        // DOM observation below can supply profile data.
        const receipt = z
          .object({
            accountId: z.string().optional(),
            accountSite: z.string().optional(),
            url: z.string().optional(),
            authentication: z.object({ status: z.string() }).optional()
          })
          .parse(raw)
        if (
          l.accountId
            ? receipt.accountId !== l.accountId || receipt.accountSite !== 'own'
            : !!receipt.accountId || receipt.accountSite === 'other'
        ) {
          keepTab = false
          throw new Issue('denied')
        }
        requireThat(!receipt.authentication || receipt.authentication.status === 'no-wall', 'denied')
        requireThat(!receipt.url || receipt.url === 'about:blank' || allowed(receipt.url), 'denied')
        finishPreview = startSyncPreview(c, l, recheck, preview, pageContextId, run, allowed)
        if (!reused) {
          const settled = await run('page.wait', { pageContextId, until: 'settled', timeoutMs: 15000 })
          const wait = z.object({ pageContextId: z.string() }).safeParse(settled)
          if (wait.success) requireThat(wait.data.pageContextId === pageContextId, 'stale')
        }
        recheck()
      } else {
        const opened = checkPage(raw, l, !reused, address)
        if (opened.accountSite === 'other') {
          keepTab = false
          throw new Issue('denied')
        }
      }
      report?.('read')
      const observed =
        reused && reusedObserved
          ? reusedObserved
          : checkPage(
              await run('page.observe', { pageContextId, observationMode: 'dom' }),
              l,
              false,
              address
            )
      recheck()
      report?.('validate')
      requireThat(observed.pageContextId === pageContextId, 'stale')
      if (observed.accountSite === 'other') {
        keepTab = false
        throw new Issue('denied')
      }
      const result = await inspect(observed, run)
      recheck()
      success = true
      return result
    } finally {
      await finishPreview?.(success)
      if (!keepTab) clearPageFreshness(pageContextId)
      const finish = run('agent.work.finish', {
        pageContextId,
        status: success ? 'succeeded' : 'failed',
        ...(!success ? { reason: 'other' } : {}),
        keep: keepTab ? [pageContextId] : []
      })
      // A cleanup failure must not mask a verification error.
      if (success && !reused) await finish
      else await finish.catch(() => {})
    }
  })
}

export async function verifyDouyinSelf(
  c: Context,
  l: Link,
  recheck: () => void,
  expected: string,
  preview: ReportPreview | undefined,
  list: boolean
) {
  requireThat(l.platform === 'douyin' && l.bindingKind === 'local' && !l.accountId, 'denied')
  const listing = await readCenterPage(
    c,
    l,
    recheck,
    centerPreset('douyin'),
    (observed, run) => readDouyinProfile(run, observed, expected, list),
    preview
  )
  recheck()
  return listing
}

export async function captureProfile(
  c: Context,
  brand: string,
  id: string,
  l: Link,
  recheck: () => void,
  address: string,
  sync?: {
    report: (step: SyncStep) => void
    preview?: ReportPreview
    verify: () => Promise<SessionStatus>
    authorizeScheduled?: (
      details: z.infer<typeof profileDetails>,
      observedIdentity: boolean,
      session: SessionStatus
    ) => void
  }
) {
  const { report, preview } = sync ?? {}
  const observation = await readCenterPage(
    c,
    l,
    recheck,
    address,
    async (observed) => {
      const { details, observedIdentity } =
        l.platform === 'douyin'
          ? { details: douyinProfile(observed), observedIdentity: true }
          : genericPlatformProfile(observed, l)
      const time = Date.now()
      const session = (await sync?.verify()) ?? 'unchecked'
      return { details, observedIdentity, revision: observed.revision, time, session }
    },
    preview,
    report
  )
  recheck()
  report?.('stage')
  const sample = randomUUID()
  const automatic = !!sync?.authorizeScheduled
  transaction(c.db, () => {
    sync?.authorizeScheduled?.(observation.details, observation.observedIdentity, observation.session)
    if (!automatic)
      c.db.prepare('DELETE FROM account_profiles WHERE brand=? AND id=? AND accepted=0').run(brand, id)
    c.db
      .prepare(
        `INSERT INTO account_profiles(brand,id,sample,instance,work_id,source,url,revision,observed_at,details,accepted)
      VALUES(?,?,?,?,?,'dsphere-agent',?,?,?,?,?)`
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
        JSON.stringify(observation.details),
        Number(automatic)
      )
  })
  const result = latest(c, brand, id, automatic)
  requireThat(result?.sample === sample, 'stale')
  return { sample: result, session: observation.session }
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
