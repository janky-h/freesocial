import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { platformTrendSources, trendSourceFor, type PlatformTrendSource } from '../../shared/trends'
import type { AutomationBinding } from '../../shared/types'
import { operation, scope, type Context } from '../../main/runtime/core/operation'
import { Issue, pref, requireThat, transaction } from '../../main/runtime/core/storage'
import { attr, elements, isAuthWall, text, tryDocument, view, type Element, type View } from './page'
import {
  PAGE_FRESHNESS_TTL_MS,
  findReusablePage,
  needsReactiveReload,
  recordPageLoaded,
  reloadReusedPage,
  sameOriginAndPath,
  shouldReloadReusedPage
} from './pageReuse'

export type TrendItem = {
  rank: number
  topic: string
  volume: string
  url?: string
  tag?: string
}

export type PlatformTrendSample = {
  id: string
  at: number
  url: string
  revision: string
  instance: string
  partial: boolean
  items: TrendItem[]
}

export type PlatformTrendState = {
  platform: string
  url: string
  label: { en: string; 'zh-CN': string }
  enabled: boolean
  intervalMinutes: number
  due: number | null
  lastAttempt: number | null
  error: string | null
  history: PlatformTrendSample[]
}

const MAX_TREND_ITEMS = 30
const VOLUME_RE =
  /(?:\d+(?:,\d{3})*(?:\.\d+)?\s*(?:万|亿|[KMB])?\+?\s*(?:热度|热值|阅读|播放|观看|讨论|人看过|人在看|万热度|赞|点赞|views?|posts?|tweets?|upvotes?|points?|comments?|searches?)|(?:\d+(?:\.\d+)?[万亿KMB]\+?))/i
const TAG_RE = /^(?:热|新|爆|沸|荐|商|独家|首发|HOT|NEW|LIVE|Trending)$/i
const NAV_NOISE_RE =
  /^(?:首页|主页|发现|关注|朋友|我的|登录|注册|下载|客户端|关于|帮助|隐私|协议|设置|更多|搜索|换一换|查看全部|展开|收起|顶部|返回|热搜榜|实时热点|综合|视频|图片|文章|直播|home|explore|for you|following|trending|news|sports|entertainment|sign in|log in|sign up|login|register|download|about|help|privacy|terms|cookies?|settings|more|search|show more|see more|open app|get app|back to top|skip to|menu|notifications|messages|profile|premium|accessibility|ads info)$/i

function cleanText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

function normalizeUrl(raw: string | undefined, baseUrl: string): string | undefined {
  if (!raw) return undefined
  try {
    const u = new URL(raw, baseUrl)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined
    if (u.username || u.password) return undefined
    return u.href
  } catch {
    return undefined
  }
}

function extractVolume(raw: string): string {
  const m = VOLUME_RE.exec(raw)
  return m ? cleanText(m[0]) : ''
}

function validTopicText(topic: string): boolean {
  const t = cleanText(topic)
  if (t.length < 2 || t.length > 180) return false
  if (/^\d+$/.test(t)) return false
  if (/^https?:\/\//i.test(t)) return false
  if (NAV_NOISE_RE.test(t)) return false
  if (/^(?:\d+(?:\.\d+)?[万亿KMB]\+?|\d+\s*(?:万|亿)?(?:热度|播放|views?|posts?))$/i.test(t))
    return false
  return true
}

function pushCandidate(
  out: Omit<TrendItem, 'rank'>[],
  seen: Set<string>,
  rawTopic: string,
  rawVolume = '',
  rawUrl?: string,
  rawTag?: string,
  baseUrl = 'https://example.com/'
) {
  let topic = cleanText(rawTopic)
    .replace(/^\d{1,2}[.、)\s]+(?=\S)/, '')
    .trim()
  let tag = cleanText(rawTag || '')
  if (tag && !TAG_RE.test(tag)) tag = ''
  let volume = cleanText(rawVolume)

  // Peel trailing volume or hot tag glued onto the title
  if (!volume) {
    const trailingVol =
      /\s+(\d+(?:,\d{3})*(?:\.\d+)?\s*(?:万|亿|[KMB])?\+?\s*(?:热度|热值|万热度|播放|观看|views?|posts?|upvotes?))$/i.exec(
        topic
      )
    if (trailingVol) {
      volume = cleanText(trailingVol[1])
      topic = topic.slice(0, trailingVol.index).trim()
    }
  }
  if (!tag) {
    const trailingTag = /\s+(热|新|爆|沸|独家|HOT|NEW)$/i.exec(topic)
    if (trailingTag) {
      tag = trailingTag[1]
      topic = topic.slice(0, trailingTag.index).trim()
    }
  }

  if (!validTopicText(topic)) return
  const key = topic.toLowerCase()
  if (seen.has(key)) return
  seen.add(key)
  const url = normalizeUrl(rawUrl, baseUrl)
  out.push({
    topic,
    volume,
    ...(url ? { url } : {}),
    ...(tag ? { tag } : {})
  })
}

function stripNonContent(nodes: Element[]): Element[] {
  return nodes.filter((n) => !['script', 'style', 'noscript', 'template', 'svg'].includes(n.tagName))
}

function extractFromDom(platform: string, observed: View, baseUrl: string): Omit<TrendItem, 'rank'>[] {
  const all = stripNonContent(tryDocument(observed))
  if (!all.length) return []
  const out: Omit<TrendItem, 'rank'>[] = []
  const seen = new Set<string>()

  if (platform === 'douyin') {
    const hotContainer = all.find((e) => attr(e, 'data-e2e') === 'search-hot-container')
    const hotItems = hotContainer
      ? elements(hotContainer).filter((e) => attr(e, 'data-index') !== '')
      : all.filter(
          (e) =>
            attr(e, 'data-index') !== '' &&
            (attr(e, 'data-text') || /\b(?:hot|trend)\b/i.test(attr(e, 'class') + attr(e, 'data-e2e')))
        )
    for (const item of hotItems) {
      const sub = elements(item)
      const dataText = attr(item, 'data-text').trim()
      const link = sub.find((e) => e.tagName === 'a' && attr(e, 'href'))
      const titleNode = sub.find(
        (e) =>
          /\b(?:hot-title|trend-title|title)\b/i.test(attr(e, 'class')) ||
          /^(?:hot-item|hot-title)$/.test(attr(e, 'data-e2e'))
      )
      const rawTitle = dataText || (titleNode ? text(titleNode) : '') || (link ? text(link) : text(item))
      const fullText = text(item)
      const remainder = dataText ? fullText.replace(dataText, '') : fullText
      const vol = extractVolume(remainder)
      const tagNode = sub.find((e) => TAG_RE.test(text(e)))
      pushCandidate(
        out,
        seen,
        rawTitle,
        vol,
        link ? attr(link, 'href') : undefined,
        tagNode ? text(tagNode) : '',
        baseUrl
      )
    }
    if (out.length) return out.slice(0, MAX_TREND_ITEMS)
  }

  if (platform === 'sinaweibo') {
    const rows = all.filter((e) => e.tagName === 'tr')
    for (const row of rows) {
      const cells = elements(row).filter((e) => e.tagName === 'td')
      if (cells.length < 2) continue
      const td2 = cells.find((c) => attr(c, 'class').includes('td-02')) ?? cells[1]
      const td3 = cells.find((c) => attr(c, 'class').includes('td-03')) ?? cells[2]
      const link = elements(td2).find((e) => e.tagName === 'a' && attr(e, 'href'))
      if (!link) continue
      const span = elements(td2).find((e) => e.tagName === 'span')
      const vol = span ? cleanText(text(span)) : extractVolume(text(td2).replace(text(link), ''))
      const tag = td3 ? cleanText(text(td3)) : ''
      pushCandidate(out, seen, text(link), vol, attr(link, 'href'), tag, baseUrl)
    }
    if (out.length) return out.slice(0, MAX_TREND_ITEMS)
  }

  if (platform === 'zhihu') {
    const cards = all.filter(
      (e) =>
        (e.tagName === 'section' || e.tagName === 'article' || e.tagName === 'div') &&
        /\bHotItem\b/.test(attr(e, 'class'))
    )
    for (const card of cards) {
      const sub = elements(card)
      const heading = sub.find((e) => e.tagName === 'h2' || /\bHotItem-title\b/.test(attr(e, 'class')))
      const link = sub.find((e) => e.tagName === 'a' && /\/question\//.test(attr(e, 'href')))
      const metrics = sub.find((e) => /\bHotItem-metrics\b/.test(attr(e, 'class')))
      const title = heading ? text(heading) : link ? text(link) : ''
      const vol = metrics
        ? extractVolume(text(metrics)) || cleanText(text(metrics))
        : extractVolume(text(card))
      pushCandidate(out, seen, title, vol, link ? attr(link, 'href') : undefined, '', baseUrl)
    }
    if (out.length) return out.slice(0, MAX_TREND_ITEMS)
  }

  if (platform === 'bilibili') {
    const cards = all.filter((e) => /\bvideo-card\b/.test(attr(e, 'class')))
    for (const card of cards) {
      const sub = elements(card)
      const link = sub.find((e) => e.tagName === 'a' && /\/video\/(?:BV|av)/i.test(attr(e, 'href')))
      const titleNode = sub.find((e) => /\bvideo-name\b|title/i.test(attr(e, 'class'))) ?? link
      if (!titleNode) continue
      const vol = extractVolume(text(card).replace(text(titleNode), ''))
      pushCandidate(out, seen, text(titleNode), vol, link ? attr(link, 'href') : undefined, '', baseUrl)
    }
    if (!out.length) {
      for (const a of all) {
        if (a.tagName === 'a' && /\/video\/(?:BV|av)/i.test(attr(a, 'href'))) {
          pushCandidate(out, seen, attr(a, 'title') || text(a), '', attr(a, 'href'), '', baseUrl)
        }
      }
    }
    if (out.length) return out.slice(0, MAX_TREND_ITEMS)
  }

  if (platform === 'xiaohongshu') {
    const cards = all.filter(
      (e) =>
        (e.tagName === 'section' || e.tagName === 'article') && /\bnote-item\b/i.test(attr(e, 'class'))
    )
    for (const card of cards) {
      const sub = elements(card)
      const titleNode = sub.find((e) => /\btitle\b/i.test(attr(e, 'class')))
      const link = sub.find((e) => e.tagName === 'a' && /\/explore\//.test(attr(e, 'href')))
      const countNode = sub.find((e) => /\bcount\b/i.test(attr(e, 'class')))
      const title = titleNode ? text(titleNode) : link ? text(link) : ''
      const vol = countNode ? cleanText(text(countNode)) : ''
      pushCandidate(out, seen, title, vol, link ? attr(link, 'href') : undefined, '', baseUrl)
    }
    if (out.length) return out.slice(0, MAX_TREND_ITEMS)
  }

  if (platform === 'x') {
    const cells = all.filter((e) => attr(e, 'data-testid') === 'trend')
    for (const cell of cells) {
      const spans = elements(cell)
        .filter((e) => e.tagName === 'span')
        .map((e) => cleanText(text(e)))
        .filter(Boolean)
      const uniqueLines = Array.from(new Set(spans))
      const vol = uniqueLines.find((line) => /\b(?:posts?|tweets?)\b|帖子/i.test(line)) || ''
      const topic =
        uniqueLines.find(
          (line) =>
            line !== vol &&
            !/·\s*Trending|Trending in|趋势$/i.test(line) &&
            !/^\d+$/.test(line) &&
            validTopicText(line)
        ) || ''
      pushCandidate(out, seen, topic, vol, undefined, '', baseUrl)
    }
    if (out.length) return out.slice(0, MAX_TREND_ITEMS)
  }

  if (platform === 'youtube') {
    const links = all.filter(
      (e) =>
        e.tagName === 'a' &&
        (attr(e, 'id') === 'video-title' || /\/(?:watch\?v=|shorts\/)/.test(attr(e, 'href')))
    )
    for (const a of links) {
      const title = attr(a, 'title') || text(a)
      const aria = attr(a, 'aria-label')
      const vol = extractVolume(aria)
      pushCandidate(out, seen, title, vol, attr(a, 'href'), '', baseUrl)
    }
    if (out.length) return out.slice(0, MAX_TREND_ITEMS)
  }

  if (platform === 'reddit') {
    const posts = all.filter((e) => e.tagName === 'shreddit-post')
    for (const post of posts) {
      const title = attr(post, 'post-title')
      const href = attr(post, 'permalink') || attr(post, 'content-href')
      const score = attr(post, 'score')
      pushCandidate(out, seen, title, score ? `${score} upvotes` : '', href, '', baseUrl)
    }
    if (!out.length) {
      for (const a of all) {
        if (a.tagName === 'a' && /\/r\/[^/]+\/comments\//.test(attr(a, 'href'))) {
          pushCandidate(out, seen, text(a), '', attr(a, 'href'), '', baseUrl)
        }
      }
    }
    if (out.length) return out.slice(0, MAX_TREND_ITEMS)
  }

  // Generic table with Topic/Volume or 话题/热度 headers
  for (const table of all.filter((e) => e.tagName === 'table')) {
    if (!/Topic\s*Volume|(?:话题|热点|热搜)\s*(?:热度|热值|指数)/i.test(text(table))) continue
    for (const row of elements(table).filter((e) => e.tagName === 'tr')) {
      const cells = elements(row).filter((e) => e.tagName === 'td')
      if (!cells.length) continue
      const link = elements(row).find((e) => e.tagName === 'a' && attr(e, 'href'))
      const topicCell = cells.find((c) => validTopicText(text(c)))
      if (!topicCell) continue
      const volCell = cells.find((c) => c !== topicCell && extractVolume(text(c)))
      pushCandidate(
        out,
        seen,
        link ? text(link) : text(topicCell),
        volCell ? cleanText(text(volCell)) : '',
        link ? attr(link, 'href') : undefined,
        '',
        baseUrl
      )
    }
    if (out.length) return out.slice(0, MAX_TREND_ITEMS)
  }

  // Generic content/topic link extraction for remaining platforms (TikTok, Kuaishou, Instagram, LinkedIn, Threads, Bluesky, Pinterest, Weixin)
  const hrefPatternByPlatform: Record<string, RegExp> = {
    douyin: /\/(?:hot|search|video)\//i,
    xiaohongshu: /\/explore\/[a-zA-Z0-9]+/i,
    sinaweibo: /\/weibo\?q=|s\.weibo\.com/i,
    zhihu: /\/question\/\d+/i,
    bilibili: /\/video\/(?:BV|av)/i,
    kuaishou: /\/(?:short-video|brilliant|search)/i,
    tiktok: /\/(?:video|tag|discover)\//i,
    youtube: /\/(?:watch\?v=|shorts\/)/i,
    reddit: /\/comments\//i,
    instagram: /\/(?:p|reel|explore\/tags)\//i,
    linkedin: /\/(?:news|feed\/update|posts|pulse)\//i,
    threads: /\/post\/|\/search\?q=/i,
    bluesky: /\/post\/|\/search\?q=/i,
    pinterest: /\/(?:ideas|pin)\//i,
    'weixin-official': /\/s\/|appmsg/i
  }
  const hrefPattern =
    hrefPatternByPlatform[platform] || /\/(?:hot|trend|topic|tag|hashtag|question|video|explore)\//i

  for (const node of all) {
    if (
      /^(?:hot-item|hot-title|trend-title|challenge-name|trending-topic)$/.test(
        attr(node, 'data-e2e')
      ) ||
      /\b(?:hot-title|trend-title|hot-word)\b/.test(attr(node, 'class'))
    ) {
      const link = node.tagName === 'a' ? node : elements(node).find((e) => e.tagName === 'a')
      pushCandidate(out, seen, text(node), '', link ? attr(link, 'href') : undefined, '', baseUrl)
    }
  }
  if (out.length >= 3) return out.slice(0, MAX_TREND_ITEMS)

  for (const a of all) {
    if (a.tagName !== 'a') continue
    const href = attr(a, 'href')
    if (!href || !hrefPattern.test(href)) continue
    const label = attr(a, 'title') || text(a)
    pushCandidate(out, seen, label, '', href, '', baseUrl)
  }

  return out.slice(0, MAX_TREND_ITEMS)
}

function extractFromMarkdown(
  platform: string,
  markdown: string,
  baseUrl: string
): Omit<TrendItem, 'rank'>[] {
  if (!markdown.trim()) return []
  const out: Omit<TrendItem, 'rank'>[] = []
  const seen = new Set<string>()
  const lines = markdown
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

  const linkPattern = /\[([^\]]{2,160})\]\(([^)\s]+)\)/g
  const contentHrefByPlatform: Record<string, RegExp> = {
    douyin: /\/(?:hot|search|video)\//i,
    xiaohongshu: /\/explore\/[a-zA-Z0-9]+/i,
    sinaweibo: /weibo\?q=|s\.weibo\.com/i,
    zhihu: /\/question\/\d+/i,
    bilibili: /\/video\/(?:BV|av)/i,
    kuaishou: /\/(?:short-video|brilliant|search)/i,
    x: /\/search\?q=|\/hashtag\/|\/i\/trends/i,
    youtube: /\/(?:watch\?v=|shorts\/)/i,
    tiktok: /\/(?:video|tag|discover)\//i,
    reddit: /\/comments\//i,
    instagram: /\/(?:p|reel|explore\/tags)\//i,
    linkedin: /\/(?:news|feed\/update|posts|pulse)\//i,
    threads: /\/post\/|\/search\?q=/i,
    bluesky: /\/post\/|\/search\?q=/i,
    pinterest: /\/(?:ideas|pin)\//i,
    'weixin-official': /\/s\/|cgi-bin\/appmsg/i
  }
  const hrefRe = contentHrefByPlatform[platform]

  // Pass 1: Ranked list lines and markdown links matching platform content/topic paths
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const nextLine = lines[i + 1] || ''
    const isRanked = /^(?:\d{1,2}[.、)\s]+|\|\s*\d{1,2}\s*\|)/.test(line)
    const isHeading = /^#{1,4}\s+/.test(line)

    const links = Array.from(line.matchAll(linkPattern))
    if (links.length) {
      for (const m of links) {
        const label = m[1].replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim()
        const href = m[2]
        if (!label) continue
        if (!isRanked && !isHeading && hrefRe && !hrefRe.test(href)) continue
        const rest = line.replace(m[0], ' ')
        const vol = extractVolume(rest) || (nextLine.length <= 48 ? extractVolume(nextLine) : '')
        pushCandidate(out, seen, label, vol, href, '', baseUrl)
      }
      continue
    }

    if (isRanked) {
      const stripped = line
        .replace(/^\|\s*\d{1,2}\s*\|\s*/, '')
        .replace(/\|/g, ' ')
        .replace(/^\d{1,2}[.、)\s]+/, '')
        .trim()
      const vol = extractVolume(stripped) || (nextLine.length <= 48 ? extractVolume(nextLine) : '')
      const topic = vol ? stripped.replace(vol, '').trim() : stripped
      pushCandidate(out, seen, topic, vol, undefined, '', baseUrl)
      continue
    }

    if (isHeading) {
      const heading = line.replace(/^#{1,4}\s+/, '').trim()
      const vol = nextLine.length <= 48 ? extractVolume(nextLine) : ''
      if (vol || heading.length >= 6) {
        pushCandidate(out, seen, heading, vol, undefined, '', baseUrl)
      }
    }
  }

  return out.slice(0, MAX_TREND_ITEMS)
}

export function extractTrendingTopics(
  platform: string,
  observed: View,
  markdown = '',
  baseUrl?: string
): TrendItem[] {
  const originUrl = baseUrl || observed.url
  const fromDom = extractFromDom(platform, observed, originUrl)
  const fromMd = extractFromMarkdown(platform, markdown || observed.semanticText || '', originUrl)

  const chosen =
    fromDom.length >= fromMd.length && fromDom.length > 0
      ? fromDom
      : fromMd.length > 0
        ? fromMd
        : fromDom
  return chosen.slice(0, MAX_TREND_ITEMS).map((item, idx) => ({
    rank: idx + 1,
    ...item
  }))
}

export function ensureBuiltInPlatformTrends(db: DatabaseSync, brand: string) {
  const now = Date.now()
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO platform_trends(brand, platform, url, enabled, interval_minutes, due)
     VALUES(?, ?, ?, ?, ?, ?)`
  )
  for (const source of platformTrendSources) {
    stmt.run(
      brand,
      source.platform,
      source.url,
      source.autoEnabledByDefault ? 1 : 0,
      60,
      source.autoEnabledByDefault ? now : null
    )
  }
}

function allowedTrendUrl(source: PlatformTrendSource, raw: string): boolean {
  if (!URL.canParse(raw)) return false
  const u = new URL(raw)
  return source.allowedOrigins.includes(u.origin) && !u.username && !u.password
}

function isTrendAuthWall(v: View, source: PlatformTrendSource): boolean {
  if (v.authentication && v.authentication.status !== 'no-wall') return true
  try {
    const u = new URL(v.url)
    if (
      /\/(cgi-bin\/login\w*|login\w*|signin|sign-in|passport|oauth|i\/flow\/login|account\/login)(\/|$|\?)/i.test(
        u.pathname
      ) ||
      /^(passport|login|accounts)\./i.test(u.hostname)
    ) {
      return true
    }
  } catch {
    return false
  }
  return isAuthWall(v, {
    origin: source.allowedOrigins[0],
    url: source.url,
    handle: '',
    profile: '/',
    channel: source.platform === 'weixin-official' ? 'weixin-official' : undefined
  })
}

async function resolveTrendInstance(c: Context, brand: string, explicit?: string): Promise<string> {
  const browser = await c.ports.detect(c.signal)
  const online = browser.instances
  requireThat(online.length > 0, 'connection')
  if (explicit) {
    const match = online.find((item) => item.id === explicit)
    requireThat(match, 'connection')
    return match.id
  }
  const rawBinding = pref(c.db, 'automation_binding:' + brand)
  if (rawBinding) {
    try {
      const parsed = JSON.parse(rawBinding) as AutomationBinding
      if (parsed.instance && online.some((item) => item.id === parsed.instance)) {
        return parsed.instance
      }
    } catch {
      // Ignore malformed preference
    }
  }
  return online[0].id
}

function extractMarkdownText(raw: unknown): string {
  if (typeof raw === 'string') return raw
  const parsed = z
    .object({
      markdown: z.string().optional(),
      content: z.string().optional(),
      text: z.string().optional()
    })
    .safeParse(raw)
  if (!parsed.success) return ''
  return parsed.data.markdown || parsed.data.content || parsed.data.text || ''
}

async function scrapeTrendViaDsphere(
  c: Context,
  source: PlatformTrendSource,
  instance: string
): Promise<{ url: string; revision: string; items: TrendItem[]; partial: boolean }> {
  return c.ports.session(c.signal, instance, async (run) => {
    const steps = [
      `Open ${source.platform} trending page`,
      `Collect top trending topics from ${source.url}`
    ]
    const taskDescription = `Read-only collection of top trending topics from ${source.url} in FreeSocial.`
    let openedView: View | undefined
    let reused = false
    let reloaded = false
    const candidate = await findReusablePage(run, {
      matchUrl: (u) => allowedTrendUrl(source, u) && sameOriginAndPath(u, source.url)
    })
    if (candidate) {
      if (
        shouldReloadReusedPage(candidate.pageContextId, candidate.url, {
          mode: 'ttl',
          ttlMs: PAGE_FRESHNESS_TTL_MS.trend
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
      const observeCandidate = async () =>
        view.safeParse(
          await run('page.observe', {
            pageContextId: candidate.pageContextId,
            observationMode: 'dom'
          }).catch(() => null)
        )
      let probe = await observeCandidate()
      const probeAuthWall = probe.success ? isTrendAuthWall(probe.data, source) : false
      if (!reloaded && (!probe.success || needsReactiveReload(probe.data, probeAuthWall))) {
        reloaded = await reloadReusedPage(
          run,
          candidate.pageContextId,
          taskDescription,
          candidate.url,
          true
        )
        if (reloaded) probe = await observeCandidate()
      }
      if (
        probe.success &&
        probe.data.pageContextId === candidate.pageContextId &&
        probe.data.rendered !== false &&
        !(typeof probe.data.documentStatus === 'number' && probe.data.documentStatus >= 400) &&
        allowedTrendUrl(source, probe.data.url) &&
        !isTrendAuthWall(probe.data, source)
      ) {
        reused = true
        openedView = probe.data
      }
    }
    if (!openedView) {
      const openedRaw = await run('page.open', {
        url: source.url,
        taskDescription,
        taskKind: 'collection',
        taskMode: 'continue',
        taskSteps: steps,
        recording: 'continue-without-recording',
        waitUntil: 'settled'
      })
      openedView = view.parse(openedRaw)
      recordPageLoaded(openedView.pageContextId, openedView.url, openedView.revision)
    }
    const { pageContextId } = openedView
    let passed = false
    try {
      const readSnapshot = async () => {
        const obsRaw = await run('page.observe', { pageContextId, observationMode: 'dom' })
        const obs = view.parse(obsRaw)
        const mdRaw = await run('page.markdown', { pageContextId }).catch(() => null)
        const md = extractMarkdownText(mdRaw)
        return { obs, md }
      }

      if (isTrendAuthWall(openedView, source)) throw new Issue('needs-auth')
      requireThat(openedView.rendered !== false, 'denied')
      requireThat(allowedTrendUrl(source, openedView.url), 'denied')

      if (!reused) {
        await run('agent.work.step', { pageContextId, step: steps[0], status: 'succeeded' }).catch(
          () => {}
        )
      }

      let obs = openedView
      let md = ''
      if (reused) {
        const mdRaw = await run('page.markdown', { pageContextId }).catch(() => null)
        md = extractMarkdownText(mdRaw)
      } else {
        const first = await readSnapshot()
        obs = first.obs
        md = first.md
      }
      if (isTrendAuthWall(obs, source)) throw new Issue('needs-auth')
      requireThat(obs.rendered !== false && allowedTrendUrl(source, obs.url), 'denied')

      let items = extractTrendingTopics(source.platform, obs, md, obs.url)

      // Reactive reload when a warm reused tab has no extracted topics yet.
      if (!items.length && reused && !reloaded) {
        reloaded = await reloadReusedPage(run, pageContextId, taskDescription, obs.url, true)
        if (reloaded) {
          const refreshed = await readSnapshot()
          obs = refreshed.obs
          md = refreshed.md
          if (isTrendAuthWall(obs, source)) throw new Issue('needs-auth')
          requireThat(obs.rendered !== false && allowedTrendUrl(source, obs.url), 'denied')
          items = extractTrendingTopics(source.platform, obs, md, obs.url)
        }
      }

      // SPA trend feeds occasionally need one extra settled cycle to hydrate ranked cards.
      if (!items.length) {
        await run('page.wait', { pageContextId, until: 'settled', timeoutMs: 4000 }).catch(() => {})
        const second = await readSnapshot()
        obs = second.obs
        md = second.md
        if (isTrendAuthWall(obs, source)) throw new Issue('needs-auth')
        requireThat(obs.rendered !== false && allowedTrendUrl(source, obs.url), 'denied')
        items = extractTrendingTopics(source.platform, obs, md, obs.url)
      }

      requireThat(items.length > 0, 'unsupported')
      if (!reused) {
        await run('agent.work.step', { pageContextId, step: steps[1], status: 'succeeded' }).catch(
          () => {}
        )
      }
      passed = true
      return {
        url: obs.url,
        revision: obs.revision,
        items,
        partial: Boolean(obs.dom?.truncated && !md.trim())
      }
    } finally {
      await run('agent.work.finish', {
        pageContextId,
        status: passed ? 'succeeded' : 'failed',
        ...(!passed ? { reason: 'other' } : {}),
        keep: [pageContextId]
      }).catch(() => {})
    }
  })
}

export async function scrapePlatformTrend(
  c: Context,
  brand: string,
  platform: string,
  explicitInstance?: string
): Promise<PlatformTrendSample> {
  const source = trendSourceFor(platform)
  requireThat(source, 'unsupported')
  ensureBuiltInPlatformTrends(c.db, brand)
  const instance = await resolveTrendInstance(c, brand, explicitInstance)

  return c.queue.enqueue(
    {
      id: `trend:${brand}:${platform}`,
      brand,
      kind: 'watch',
      account: platform,
      instance
    },
    c.signal,
    async (signal) => {
      const scoped: Context = Object.create(c, { signal: { value: signal, enumerable: true } })
      const now = Date.now()
      try {
        const result = await scrapeTrendViaDsphere(scoped, source, instance)
        const sampleId = randomUUID()
        const savedAt = Date.now()
        transaction(c.db, () => {
          c.db
            .prepare(
              `INSERT INTO platform_trend_samples(id, brand, platform, at, source, url, revision, instance, items, partial)
               VALUES(?, ?, ?, ?, 'dsphere-agent', ?, ?, ?, ?, ?)`
            )
            .run(
              sampleId,
              brand,
              platform,
              savedAt,
              result.url,
              result.revision,
              instance,
              JSON.stringify(result.items),
              Number(result.partial)
            )
          c.db
            .prepare(
              `UPDATE platform_trends
               SET last_attempt=?, error=NULL,
                   due=CASE WHEN enabled=1 AND interval_minutes>0 THEN ? + interval_minutes * 60000 ELSE NULL END
               WHERE brand=? AND platform=?`
            )
            .run(savedAt, savedAt, brand, platform)
        })
        c.changed()
        return {
          id: sampleId,
          at: savedAt,
          url: result.url,
          revision: result.revision,
          instance,
          partial: result.partial,
          items: result.items
        }
      } catch (err) {
        const code = err instanceof Issue ? err.code : 'connection'
        c.db
          .prepare(
            `UPDATE platform_trends
             SET last_attempt=?, error=?,
                 due=CASE WHEN enabled=1 AND interval_minutes>0 THEN ? + MAX(interval_minutes, 15) * 60000 ELSE NULL END
             WHERE brand=? AND platform=?`
          )
          .run(now, code, now, brand, platform)
        c.changed()
        throw err
      }
    }
  )
}

export async function runDuePlatformTrend(c: Context, brand: string): Promise<boolean> {
  ensureBuiltInPlatformTrends(c.db, brand)
  const now = Date.now()
  const row = c.db
    .prepare(
      `SELECT platform, interval_minutes FROM platform_trends
       WHERE brand=? AND enabled=1 AND interval_minutes>0 AND due<=?
       ORDER BY due ASC LIMIT 1`
    )
    .get(brand, now) as { platform: string; interval_minutes: number } | undefined
  if (!row) return false

  // If DSphere Browser is currently offline, defer silently so automatic scraping resumes once online.
  const browser = await c.ports.detect(c.signal).catch(() => ({ status: 'offline', instances: [] }))
  if (!browser.instances.length) {
    c.db
      .prepare('UPDATE platform_trends SET due=? WHERE brand=? AND platform=?')
      .run(now + 5 * 60_000, brand, row.platform)
    return false
  }

  try {
    await scrapePlatformTrend(c, brand, row.platform)
  } catch {
    // Error and backoff are persisted in platform_trends without discarding earlier SQLite snapshots.
  }
  return true
}

export function listPlatformTrends(db: DatabaseSync, brand: string): PlatformTrendState[] {
  ensureBuiltInPlatformTrends(db, brand)
  const rows = db
    .prepare(
      `SELECT platform, url, enabled, interval_minutes, due, last_attempt, error
       FROM platform_trends WHERE brand=?`
    )
    .all(brand) as Array<{
    platform: string
    url: string
    enabled: number
    interval_minutes: number
    due: number | null
    last_attempt: number | null
    error: string | null
  }>
  const rowMap = new Map(rows.map((r) => [r.platform, r]))

  const sampleStmt = db.prepare(
    `SELECT id, at, url, revision, instance, items, partial
     FROM platform_trend_samples
     WHERE brand=? AND platform=?
     ORDER BY at DESC LIMIT 10`
  )

  return platformTrendSources.map((source) => {
    const row = rowMap.get(source.platform)
    const rawSamples = sampleStmt.all(brand, source.platform) as Array<{
      id: string
      at: number
      url: string
      revision: string
      instance: string
      items: string
      partial: number
    }>
    const history: PlatformTrendSample[] = rawSamples.map((s) => ({
      id: s.id,
      at: Number(s.at),
      url: s.url,
      revision: s.revision,
      instance: s.instance,
      partial: Boolean(s.partial),
      items: JSON.parse(s.items) as TrendItem[]
    }))
    return {
      platform: source.platform,
      url: row?.url || source.url,
      label: source.label,
      enabled: row ? Boolean(row.enabled) : source.autoEnabledByDefault,
      intervalMinutes: row ? Number(row.interval_minutes) : 60,
      due: row?.due !== null && row?.due !== undefined ? Number(row.due) : null,
      lastAttempt:
        row?.last_attempt !== null && row?.last_attempt !== undefined ? Number(row.last_attempt) : null,
      error: row?.error ?? null,
      history
    }
  })
}

const platformId = z.string().trim().min(1).max(40)
const trendInterval = z.union([z.literal(0), z.literal(30), z.literal(60), z.literal(360)])

export const trendOps = {
  'trends.list': operation(z.strictObject(scope), (c, a) => {
    requireThat(c.active === a.brand, 'forbidden')
    return { platforms: listPlatformTrends(c.db, a.brand) }
  }),
  'trends.configure': operation(
    z.strictObject({
      ...scope,
      platform: platformId,
      enabled: z.boolean().optional(),
      intervalMinutes: trendInterval.optional()
    }),
    (c, a) => {
      requireThat(c.active === a.brand, 'forbidden')
      const source = trendSourceFor(a.platform)
      requireThat(source, 'unsupported')
      ensureBuiltInPlatformTrends(c.db, a.brand)
      const existing = c.db
        .prepare('SELECT enabled, interval_minutes FROM platform_trends WHERE brand=? AND platform=?')
        .get(a.brand, a.platform) as { enabled: number; interval_minutes: number } | undefined
      const nextEnabled = a.enabled !== undefined ? a.enabled : Boolean(existing?.enabled)
      const nextInterval =
        a.intervalMinutes !== undefined ? a.intervalMinutes : Number(existing?.interval_minutes ?? 60)
      const now = Date.now()
      const nextDue = nextEnabled && nextInterval > 0 ? now + nextInterval * 60000 : null
      c.db
        .prepare(
          `UPDATE platform_trends
           SET enabled=?, interval_minutes=?, due=?
           WHERE brand=? AND platform=?`
        )
        .run(Number(nextEnabled), nextInterval, nextDue, a.brand, a.platform)
      c.changed()
      return listPlatformTrends(c.db, a.brand).find((item) => item.platform === a.platform)!
    }
  ),
  'trends.scrape': operation(
    z.strictObject({
      ...scope,
      platform: platformId,
      instance: z.string().trim().min(1).max(180).optional()
    }),
    async (c, a) => {
      requireThat(c.active === a.brand, 'forbidden')
      return scrapePlatformTrend(c, a.brand, a.platform, a.instance)
    }
  ),
  'trends.scrapeAll': operation(
    z.strictObject({
      ...scope,
      platforms: z.array(platformId).max(20).optional()
    }),
    async (c, a) => {
      requireThat(c.active === a.brand, 'forbidden')
      ensureBuiltInPlatformTrends(c.db, a.brand)
      const targets = a.platforms?.length
        ? a.platforms.filter((id) => !!trendSourceFor(id))
        : listPlatformTrends(c.db, a.brand)
            .filter((item) => item.enabled)
            .map((item) => item.platform)
      requireThat(targets.length > 0, 'empty')
      // Fail fast with connection error if DSphere Browser is offline before looping.
      const instance = await resolveTrendInstance(c, a.brand)
      let scraped = 0
      let failed = 0
      const errors: Record<string, string> = {}
      for (const platform of targets) {
        if (c.signal.aborted) break
        try {
          await scrapePlatformTrend(c, a.brand, platform, instance)
          scraped++
        } catch (err) {
          failed++
          errors[platform] = err instanceof Issue ? err.code : 'connection'
        }
      }
      return { scraped, failed, errors }
    }
  ),
  'trends.openInBrowser': operation(
    z.strictObject({
      ...scope,
      platform: platformId
    }),
    async (c, a) => {
      requireThat(c.active === a.brand, 'forbidden')
      const source = trendSourceFor(a.platform)
      requireThat(source, 'unsupported')
      const instance = await resolveTrendInstance(c, a.brand)
      return c.ports.session(c.signal, instance, async (run) => {
        const existing = await findReusablePage(run, {
          matchUrl: (u) => allowedTrendUrl(source, u) && sameOriginAndPath(u, source.url)
        })
        if (existing) {
          await run('page.focus', { pageContextId: existing.pageContextId }).catch(() => {})
          return { url: existing.url, instance }
        }
        const openedRaw = await run('page.open', {
          url: source.url,
          taskDescription: `Open ${source.platform} trending page in DSphere Browser.`,
          taskKind: 'browser',
          taskMode: 'continue',
          taskSteps: [`Open ${source.url}`],
          recording: 'continue-without-recording',
          waitUntil: 'settled'
        })
        const { pageContextId, url, revision } = view.parse(openedRaw)
        recordPageLoaded(pageContextId, url, revision)
        await run('agent.work.finish', {
          pageContextId,
          status: 'succeeded',
          keep: [pageContextId]
        }).catch(() => {})
        return { url, instance }
      })
    }
  )
}
