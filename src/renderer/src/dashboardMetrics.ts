import type { Output } from '../../shared/api'
import type { Account, ActiveJob, Locale } from '../../shared/types'
import { platforms } from '../../shared/catalog'

export type SocialSummary = Output<'social.list'>
export type ContentSessionSummary = Output<'content.chatList'>[number]
export type DeliveryJob = SocialSummary['jobs'][number]
export type WatchItem = SocialSummary['watches'][number]
export type SamplePoint = WatchItem['history'][number]

const DAY_MS = 24 * 60 * 60 * 1000

const CHART_COLOR_OVERRIDES: Record<string, string> = {
  douyin: '#2B303A',
  tiktok: '#383E4A',
  x: '#4B5563',
  threads: '#64748B',
  'weixin-official': '#07C160',
  wechat: '#07C160',
  xiaohongshu: '#FF2442',
  bilibili: '#00A1D6',
  youtube: '#FF0000',
  zhihu: '#0084FF',
  instagram: '#E1306C',
  sinaweibo: '#E6162D',
  kuaishou: '#FF4906',
  linkedin: '#0A66C2'
}

export function platformChartColor(platformId: string): string {
  if (CHART_COLOR_OVERRIDES[platformId]) return CHART_COLOR_OVERRIDES[platformId]
  const found = platforms.find((p) => p.id === platformId)
  if (found?.logo.color && found.logo.color.toLowerCase() !== '#000000') {
    return found.logo.color
  }
  return '#5B6472'
}

export function platformDisplayName(platformId: string, locale: Locale): string {
  const found = platforms.find((p) => p.id === platformId)
  return found ? found.name[locale] : platformId
}

/**
 * Pick the primary reach/scale metric from a validated SQLite sample.
 * Never invents 0 when no metric is present.
 */
export function extractReachMetric(
  metrics: Record<string, number> | undefined
): { key: string; value: number } | null {
  if (!metrics) return null
  for (const key of ['views', 'reads', 'impressions', 'reach', 'clicks']) {
    if (typeof metrics[key] === 'number' && Number.isFinite(metrics[key])) {
      return { key, value: metrics[key] }
    }
  }
  return null
}

/**
 * Sum engagement metrics (likes, comments, shares, saves, reposts, reactions, recommendations).
 * Returns null if none of these keys exist in the sample (distinguishing missing from 0).
 */
export function extractEngagementMetric(metrics: Record<string, number> | undefined): number | null {
  if (!metrics) return null
  const keys = ['likes', 'comments', 'shares', 'saves', 'reposts', 'reactions', 'recommendations']
  let found = false
  let total = 0
  for (const key of keys) {
    if (typeof metrics[key] === 'number' && Number.isFinite(metrics[key])) {
      found = true
      total += metrics[key]
    }
  }
  return found ? total : null
}

export function extractPrimaryMetric(
  metrics: Record<string, number> | undefined
): { key: string; value: number } | null {
  const reach = extractReachMetric(metrics)
  if (reach) return reach
  if (!metrics) return null
  for (const key of ['likes', 'comments', 'saves', 'shares', 'reposts', 'recommendations']) {
    if (typeof metrics[key] === 'number' && Number.isFinite(metrics[key])) {
      return { key, value: metrics[key] }
    }
  }
  return null
}

export function metricUnitLabel(key: string | null, locale: Locale): string {
  const labels: Record<string, [string, string]> = {
    views: ['Views', '播放'],
    reads: ['Reads', '阅读'],
    impressions: ['Impressions', '曝光'],
    reach: ['Reach', '触达'],
    clicks: ['Clicks', '点击'],
    likes: ['Likes', '点赞'],
    comments: ['Comments', '评论'],
    saves: ['Saves', '收藏'],
    shares: ['Shares', '分享'],
    reposts: ['Reposts', '转发'],
    recommendations: ['Wows', '在看']
  }
  if (!key || !labels[key]) return locale === 'zh-CN' ? '数据' : 'Metrics'
  return locale === 'zh-CN' ? labels[key][1] : labels[key][0]
}

export type ReleasePlatformItem = {
  accountId: string
  account?: Account
  platform: string
  color: string
  state: string
  mode: string
  reference: string | null
  reach: number | null
  engagement: number | null
  metricKey: string | null
}

export type ReleaseGroup = {
  id: string
  sessionId: string | null
  title: string
  subtitle: string
  publishedAt: number
  isDraftOnly: boolean
  publishedCount: number
  totalTargets: number
  allPublished: boolean
  platforms: ReleasePlatformItem[]
  totalReach: number | null
  totalEngagement: number | null
  engagementRate: number | null
  reachPlatformCount: number
  curvePoints: Array<{ at: number; value: number }>
  dailyBars: Array<{
    dayKey: string
    label: string
    value: number | null
    state: 'before' | 'missing' | 'data'
  }>
  lastSampledAt: number | null
  previousReach: number | null
  previousRatioPct: number | null
}

export function dayKey(ms: number): string {
  const d = new Date(ms)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function shortDayLabel(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function matchWatchForJob(job: DeliveryJob, watches: WatchItem[]): WatchItem | undefined {
  if (job.reference) {
    const exact = watches.find(
      (w) => w.kind === 'post' && w.account === job.account && w.url === job.reference
    )
    if (exact) return exact
  }
  // Fall back to the most recently sampled post watch on that account created around/after the job
  const accountPost = watches.find(
    (w) => w.kind === 'post' && w.account === job.account && w.history.length > 0
  )
  if (accountPost) return accountPost
  return watches.find((w) => w.kind === 'account' && w.account === job.account && w.history.length > 0)
}

export function buildReleaseGroups(
  jobs: DeliveryJob[],
  watches: WatchItem[],
  sessions: ContentSessionSummary[],
  accounts: Account[],
  now = Date.now()
): ReleaseGroup[] {
  const accountMap = new Map(accounts.map((a) => [a.id, a]))
  const grouped = new Map<string, DeliveryJob[]>()

  for (const job of jobs) {
    const groupKey = job.batch_id || `${job.doc}:v${job.revision}`
    const list = grouped.get(groupKey) || []
    list.push(job)
    grouped.set(groupKey, list)
  }

  const rawGroups: Array<{
    id: string
    sessionId: string | null
    title: string
    subtitle: string
    publishedAt: number
    isDraftOnly: boolean
    jobs: DeliveryJob[]
  }> = []

  for (const [groupKey, groupJobs] of grouped.entries()) {
    const primaryJob = groupJobs[0]
    const matchedSession = sessions.find((s) => s.title && s.title === primaryJob.docTitle)
    const rawBody = (primaryJob.docBody || matchedSession?.excerpt || '').replace(/\s+/g, ' ').trim()
    const publishedAt = Math.max(...groupJobs.map((j) => j.attempt || j.created || j.due))
    rawGroups.push({
      id: groupKey,
      sessionId: matchedSession?.id ?? null,
      title: primaryJob.docTitle?.trim() || matchedSession?.title || 'Untitled release',
      subtitle: rawBody.slice(0, 72),
      publishedAt,
      isDraftOnly: false,
      jobs: groupJobs
    })
  }

  rawGroups.sort((a, b) => b.publishedAt - a.publishedAt)

  // If there are no delivery jobs yet, surface up to 3 latest content sessions as unpublished releases
  if (!rawGroups.length && sessions.length) {
    for (const s of sessions.slice(0, 3)) {
      rawGroups.push({
        id: `session:${s.id}`,
        sessionId: s.id,
        title: s.title,
        subtitle: (s.excerpt || '').replace(/\s+/g, ' ').trim().slice(0, 72),
        publishedAt: s.updatedAt,
        isDraftOnly: true,
        jobs: []
      })
    }
  }

  const built: ReleaseGroup[] = rawGroups.slice(0, 3).map((g) => {
    const byAccount = new Map<string, DeliveryJob>()
    for (const j of g.jobs) {
      if (!byAccount.has(j.account)) byAccount.set(j.account, j)
    }

    const releasePlatforms: ReleasePlatformItem[] = []
    const curveByBucket = new Map<number, number>()
    let lastSampledAt: number | null = null

    for (const job of byAccount.values()) {
      const acc = accountMap.get(job.account)
      const platform = acc?.platform || 'unknown'
      const matchedWatch = matchWatchForJob(job, watches)
      const latestSample = matchedWatch?.history[0]
      if (latestSample && (lastSampledAt === null || latestSample.at > lastSampledAt)) {
        lastSampledAt = latestSample.at
      }
      const primary = extractPrimaryMetric(latestSample?.metrics)
      const engagement = extractEngagementMetric(latestSample?.metrics)

      if (matchedWatch) {
        for (const pt of matchedWatch.history) {
          const val = extractPrimaryMetric(pt.metrics)?.value
          if (val !== undefined) {
            // Bucket to nearest hour so multi-platform samples aggregate cleanly
            const bucket = Math.floor(pt.at / (60 * 60 * 1000)) * (60 * 60 * 1000)
            curveByBucket.set(bucket, (curveByBucket.get(bucket) ?? 0) + val)
          }
        }
      }

      releasePlatforms.push({
        accountId: job.account,
        account: acc,
        platform,
        color: platformChartColor(platform),
        state: job.state,
        mode: job.mode,
        reference: job.reference,
        reach: primary ? primary.value : null,
        engagement,
        metricKey: primary?.key ?? null
      })
    }

    releasePlatforms.sort((a, b) => (b.reach ?? -1) - (a.reach ?? -1))

    const reachItems = releasePlatforms.filter((p) => p.reach !== null)
    const engagementItems = releasePlatforms.filter((p) => p.engagement !== null)
    const totalReach = reachItems.length ? reachItems.reduce((sum, p) => sum + (p.reach ?? 0), 0) : null
    const totalEngagement = engagementItems.length
      ? engagementItems.reduce((sum, p) => sum + (p.engagement ?? 0), 0)
      : null
    const engagementRate =
      totalReach !== null && totalReach > 0 && totalEngagement !== null
        ? Number(((totalEngagement / totalReach) * 100).toFixed(1))
        : null

    const publishedCount = releasePlatforms.filter(
      (p) => p.state === 'verified' || p.state === 'drafted'
    ).length
    const totalTargets = releasePlatforms.length

    const curvePoints = Array.from(curveByBucket.entries())
      .map(([at, value]) => ({ at, value }))
      .sort((a, b) => a.at - b.at)

    // Build 3-day mini bar window ending today
    const publishDay = dayKey(g.publishedAt)
    const dailyTotals = new Map<string, number>()
    for (const pt of curvePoints) {
      const k = dayKey(pt.at)
      dailyTotals.set(k, Math.max(dailyTotals.get(k) ?? 0, pt.value))
    }
    const dailyBars: ReleaseGroup['dailyBars'] = [2, 1, 0].map((offset) => {
      const ms = now - offset * DAY_MS
      const k = dayKey(ms)
      const val = dailyTotals.get(k)
      if (val !== undefined) return { dayKey: k, label: shortDayLabel(ms), value: val, state: 'data' }
      if (k < publishDay) return { dayKey: k, label: shortDayLabel(ms), value: null, state: 'before' }
      return { dayKey: k, label: shortDayLabel(ms), value: null, state: 'missing' }
    })

    return {
      id: g.id,
      sessionId: g.sessionId,
      title: g.title,
      subtitle: g.subtitle,
      publishedAt: g.publishedAt,
      isDraftOnly: g.isDraftOnly,
      publishedCount,
      totalTargets,
      allPublished: totalTargets > 0 && publishedCount === totalTargets,
      platforms: releasePlatforms,
      totalReach,
      totalEngagement,
      engagementRate,
      reachPlatformCount: reachItems.length,
      curvePoints,
      dailyBars,
      lastSampledAt,
      previousReach: null,
      previousRatioPct: null
    }
  })

  // Attach previous release comparison strictly from SQLite totals
  for (let i = 0; i < built.length - 1; i++) {
    const curr = built[i]
    const prev = built[i + 1]
    if (prev.totalReach !== null && prev.totalReach > 0) {
      curr.previousReach = prev.totalReach
      if (curr.totalReach !== null) {
        curr.previousRatioPct = Math.round((curr.totalReach / prev.totalReach) * 100)
      }
    }
  }

  return built
}

export type SavedProfileEntry = {
  accountId: string
  profile: Output<'account.profileRefresh'>
}

export function parseDisplayedCount(raw: string | null | undefined): number | null {
  if (!raw) return null
  const clean = raw.trim().replace(/,/g, '').replace(/\+$/, '')
  const m = /^(\d+(?:\.\d+)?)(万|亿|[KMB])?$/i.exec(clean)
  if (!m) return null
  const num = Number(m[1])
  if (!Number.isFinite(num)) return null
  const unit = m[2]?.toUpperCase()
  const mult =
    unit === '万'
      ? 10_000
      : unit === '亿'
        ? 100_000_000
        : unit === 'K'
          ? 1_000
          : unit === 'M'
            ? 1_000_000
            : unit === 'B'
              ? 1_000_000_000
              : 1
  return Math.round(num * mult)
}

export type PlatformSummaryBar = {
  platform: string
  color: string
  followers: number | null
  likes: number | null
  posts: number | null
  accountCount: number
  syncedCount: number
}

export type ProfileTotalsSummary = {
  totalFollowers: number | null
  totalLikes: number | null
  totalPosts: number | null
  syncedAccounts: number
  bars: PlatformSummaryBar[]
}

export function buildProfileSummary(
  accounts: Account[],
  savedProfiles: SavedProfileEntry[]
): ProfileTotalsSummary {
  const profileByAccount = new Map(savedProfiles.map((p) => [p.accountId, p.profile]))
  const byPlatform = new Map<
    string,
    {
      followers: number | null
      likes: number | null
      posts: number | null
      accountCount: number
      syncedCount: number
    }
  >()

  let totalFollowers: number | null = null
  let totalLikes: number | null = null
  let totalPosts: number | null = null
  let syncedAccounts = 0

  for (const acc of accounts) {
    const bucket = byPlatform.get(acc.platform) ?? {
      followers: null,
      likes: null,
      posts: null,
      accountCount: 0,
      syncedCount: 0
    }
    bucket.accountCount += 1
    const prof = !acc.pending && acc.instance ? profileByAccount.get(acc.id) : undefined
    if (prof) {
      syncedAccounts += 1
      bucket.syncedCount += 1
      const f = parseDisplayedCount(prof.details.followers)
      const l = parseDisplayedCount(prof.details.likes)
      const p = parseDisplayedCount(prof.details.posts)
      if (f !== null) {
        bucket.followers = (bucket.followers ?? 0) + f
        totalFollowers = (totalFollowers ?? 0) + f
      }
      if (l !== null) {
        bucket.likes = (bucket.likes ?? 0) + l
        totalLikes = (totalLikes ?? 0) + l
      }
      if (p !== null) {
        bucket.posts = (bucket.posts ?? 0) + p
        totalPosts = (totalPosts ?? 0) + p
      }
    }
    byPlatform.set(acc.platform, bucket)
  }

  const bars: PlatformSummaryBar[] = Array.from(byPlatform.entries())
    .map(([platform, b]) => ({
      platform,
      color: platformChartColor(platform),
      ...b
    }))
    .sort((a, b) => (b.followers ?? -1) - (a.followers ?? -1) || b.accountCount - a.accountCount)

  return { totalFollowers, totalLikes, totalPosts, syncedAccounts, bars }
}

export type PlatformDistributionSlice = {
  platform: string
  color: string
  value: number | null
  sharePct: number | null
  accountCount: number
  sampledCount: number
}

export type StackedDayPoint = {
  dayKey: string
  label: string
  total: number
  byPlatform: Record<string, number>
}

export type ReleaseMarker = {
  dayKey: string
  title: string
}

export type AudienceSeries = {
  total: number | null
  deltaToday: number | null
  delta7d: number | null
  delta30d: number | null
  platformCount: number
  sampledPlatformCount: number
  slices: PlatformDistributionSlice[]
  stackedDays: StackedDayPoint[]
  stackedPlatforms: Array<{ platform: string; color: string }>
  releaseMarkers: ReleaseMarker[]
}

function latestWatchValueBefore(watch: WatchItem, cutoffMs: number): number | null {
  for (const pt of watch.history) {
    if (pt.at <= cutoffMs) {
      const m = extractPrimaryMetric(pt.metrics)
      if (m) return m.value
    }
  }
  return null
}

function watchDelta(watches: WatchItem[], cutoffMs: number): number | null {
  let hasPair = false
  let delta = 0
  for (const w of watches) {
    const latest = extractPrimaryMetric(w.history[0]?.metrics)
    if (!latest) continue
    const baseline = latestWatchValueBefore(w, cutoffMs)
    if (baseline === null) continue
    hasPair = true
    delta += latest.value - baseline
  }
  return hasPair ? delta : null
}

export function buildAudienceSeries(
  accounts: Account[],
  watches: WatchItem[],
  jobs: DeliveryJob[],
  now = Date.now()
): AudienceSeries {
  const accountMap = new Map(accounts.map((a) => [a.id, a]))
  const platformBuckets = new Map<
    string,
    { accountIds: Set<string>; watches: WatchItem[]; total: number | null; sampled: number }
  >()

  for (const acc of accounts) {
    const bucket = platformBuckets.get(acc.platform) || {
      accountIds: new Set<string>(),
      watches: [],
      total: null,
      sampled: 0
    }
    bucket.accountIds.add(acc.id)
    platformBuckets.set(acc.platform, bucket)
  }

  // Group non-trend watches by platform
  const metricWatches = watches.filter((w) => w.kind !== 'trend')
  for (const w of metricWatches) {
    const acc = accountMap.get(w.account)
    const platform = acc?.platform || 'unknown'
    const bucket = platformBuckets.get(platform) || {
      accountIds: new Set<string>(),
      watches: [],
      total: null,
      sampled: 0
    }
    bucket.watches.push(w)
    const latest = extractPrimaryMetric(w.history[0]?.metrics)
    if (latest) {
      bucket.total = (bucket.total ?? 0) + latest.value
      bucket.sampled += 1
    }
    platformBuckets.set(platform, bucket)
  }

  let grandTotal: number | null = null
  let sampledPlatformCount = 0
  for (const b of platformBuckets.values()) {
    if (b.total !== null) {
      grandTotal = (grandTotal ?? 0) + b.total
      sampledPlatformCount += 1
    }
  }

  const slices: PlatformDistributionSlice[] = Array.from(platformBuckets.entries())
    .map(([platform, b]) => ({
      platform,
      color: platformChartColor(platform),
      value: b.total,
      sharePct:
        b.total !== null && grandTotal !== null && grandTotal > 0
          ? Number(((b.total / grandTotal) * 100).toFixed(1))
          : null,
      accountCount: b.accountIds.size,
      sampledCount: b.sampled
    }))
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1))

  // Compute deltas strictly from SQLite samples
  const deltaToday = watchDelta(metricWatches, now - DAY_MS)
  const delta7d = watchDelta(metricWatches, now - 7 * DAY_MS)
  const delta30d = watchDelta(metricWatches, now - 30 * DAY_MS)

  // Build 30-day stacked series from actual sample dates
  const cutoff30 = now - 30 * DAY_MS
  const allSampleDayKeys = new Set<string>()
  const watchByDay = new Map<string, Map<string, number>>() // watchId -> dayKey -> value

  for (const w of metricWatches) {
    const map = new Map<string, number>()
    for (const pt of w.history) {
      if (pt.at < cutoff30) continue
      const m = extractPrimaryMetric(pt.metrics)
      if (!m) continue
      const dk = dayKey(pt.at)
      allSampleDayKeys.add(dk)
      map.set(dk, Math.max(map.get(dk) ?? 0, m.value))
    }
    if (map.size) watchByDay.set(w.id, map)
  }

  const sortedDays = Array.from(allSampleDayKeys).sort()
  const activePlatforms = slices
    .filter((s) => s.value !== null && s.value > 0)
    .map((s) => ({ platform: s.platform, color: s.color }))

  // Carry-forward per watch within observed window so stacked layers don't drop to 0 on days only one watch sampled
  const lastWatchVal = new Map<string, number>()
  const stackedDays: StackedDayPoint[] = sortedDays.map((dk) => {
    const byPlatform: Record<string, number> = {}
    let total = 0
    for (const w of metricWatches) {
      const dm = watchByDay.get(w.id)
      const val = dm?.get(dk)
      if (val !== undefined) lastWatchVal.set(w.id, val)
      const carry = lastWatchVal.get(w.id)
      if (carry !== undefined) {
        const platform = accountMap.get(w.account)?.platform || 'unknown'
        byPlatform[platform] = (byPlatform[platform] ?? 0) + carry
        total += carry
      }
    }
    return {
      dayKey: dk,
      label: dk.slice(5),
      total,
      byPlatform
    }
  })

  // Release markers aligned to observed sample days
  const markerMap = new Map<string, string>()
  for (const j of jobs) {
    if (j.state !== 'verified' && j.state !== 'drafted') continue
    const ts = j.attempt || j.created
    if (ts < cutoff30) continue
    const dk = dayKey(ts)
    if (!markerMap.has(dk) && j.docTitle) {
      markerMap.set(dk, j.docTitle.slice(0, 14))
    }
  }
  const releaseMarkers: ReleaseMarker[] = Array.from(markerMap.entries())
    .map(([dk, title]) => ({ dayKey: dk, title }))
    .slice(0, 3)

  return {
    total: grandTotal,
    deltaToday,
    delta7d,
    delta30d,
    platformCount: platformBuckets.size,
    sampledPlatformCount,
    slices,
    stackedDays,
    stackedPlatforms: activePlatforms,
    releaseMarkers
  }
}

export type AccountCardData = {
  account: Account
  color: string
  metricKey: string | null
  primaryValue: number | null
  deltaToday: number | null
  delta7d: number | null
  sparkline: number[]
  latestTitle: string | null
  latestValue: number | null
  prevTitle: string | null
  prevValue: number | null
  engagementRate: number | null
  unreadComments: number
  lastSampledAt: number | null
  watchCount: number
  hasError: boolean
}

export function buildAccountCards(
  accounts: Account[],
  watches: WatchItem[],
  jobs: DeliveryJob[],
  now = Date.now()
): AccountCardData[] {
  return accounts.map((account) => {
    const accountWatches = watches.filter((w) => w.account === account.id && w.kind !== 'trend')
    const accountJobs = jobs.filter((j) => j.account === account.id)
    let primaryValue: number | null = null
    let metricKey: string | null = null
    let totalEngagement: number | null = null
    let lastSampledAt: number | null = null
    let unreadComments = 0
    let hasError = false

    const bucketByDay = new Map<string, number>()

    for (const w of accountWatches) {
      if (w.error) hasError = true
      unreadComments += w.comments.filter((c) => !c.seen).length
      const latest = w.history[0]
      if (latest) {
        if (lastSampledAt === null || latest.at > lastSampledAt) lastSampledAt = latest.at
        const pm = extractPrimaryMetric(latest.metrics)
        if (pm) {
          primaryValue = (primaryValue ?? 0) + pm.value
          if (!metricKey) metricKey = pm.key
        }
        const eng = extractEngagementMetric(latest.metrics)
        if (eng !== null) totalEngagement = (totalEngagement ?? 0) + eng
      }
      for (const pt of w.history) {
        const pm = extractPrimaryMetric(pt.metrics)
        if (pm) {
          const dk = dayKey(pt.at)
          bucketByDay.set(dk, Math.max(bucketByDay.get(dk) ?? 0, pm.value))
        }
      }
    }

    const sparkline = Array.from(bucketByDay.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v)

    const deltaToday = watchDelta(accountWatches, now - DAY_MS)
    const delta7d = watchDelta(accountWatches, now - 7 * DAY_MS)

    const engagementRate =
      primaryValue !== null && primaryValue > 0 && totalEngagement !== null
        ? Number(((totalEngagement / primaryValue) * 100).toFixed(1))
        : null

    // Last 2 delivery jobs or post watches for bottom comparison strip
    const latestJob = accountJobs[0]
    const prevJob = accountJobs[1]
    const latestWatch = latestJob ? matchWatchForJob(latestJob, accountWatches) : accountWatches[0]
    const prevWatch = prevJob ? matchWatchForJob(prevJob, accountWatches) : accountWatches[1]

    const latestValue = extractPrimaryMetric(latestWatch?.history[0]?.metrics)?.value ?? null
    const prevValue =
      prevWatch && prevWatch.id !== latestWatch?.id
        ? (extractPrimaryMetric(prevWatch.history[0]?.metrics)?.value ?? null)
        : null

    return {
      account,
      color: platformChartColor(account.platform),
      metricKey,
      primaryValue,
      deltaToday,
      delta7d,
      sparkline,
      latestTitle: latestJob?.docTitle?.trim() || (latestWatch ? latestWatch.url : null),
      latestValue,
      prevTitle: prevJob?.docTitle?.trim() || null,
      prevValue,
      engagementRate,
      unreadComments,
      lastSampledAt,
      watchCount: accountWatches.length,
      hasError
    }
  })
}

export type InsightTone = 'warn' | 'reach' | 'publish' | 'engage' | 'inbox' | 'info'
export type InsightTarget = 'queue' | 'monitors' | 'inbox' | 'accounts' | 'content' | 'browser'

export type InsightItem = {
  id: string
  tag: string
  tone: InsightTone
  text: string
  highlight?: string
  target: InsightTarget
}

export function buildInsights(params: {
  locale: Locale
  accounts: Account[]
  jobs: DeliveryJob[]
  watches: WatchItem[]
  activeJobs: ActiveJob[]
  releases: ReleaseGroup[]
  audience: AudienceSeries
  accountCards: AccountCardData[]
  browserOnline: boolean
  boundEngineReady: boolean
}): InsightItem[] {
  const {
    locale,
    accounts,
    jobs,
    watches,
    activeJobs,
    releases,
    audience,
    accountCards,
    browserOnline,
    boundEngineReady
  } = params
  const zh = locale === 'zh-CN'
  const items: InsightItem[] = []

  // 1. Urgent operational alerts (blocked / sign-in required / uncertain jobs)
  const attentionJobs = jobs.filter((j) => ['needs_user', 'uncertain', 'blocked'].includes(j.state))
  if (attentionJobs.length > 0) {
    const needsAuth = attentionJobs.filter((j) => j.state === 'needs_user').length
    items.push({
      id: 'attention-jobs',
      tag: zh ? '待处理' : 'Action',
      tone: 'warn',
      highlight: zh ? `${attentionJobs.length} 条发布任务` : `${attentionJobs.length} delivery jobs`,
      text: zh
        ? needsAuth
          ? `需要处理，其中 ${needsAuth} 条等待 DSphere 浏览器登录验证。`
          : `在提交前已安全停止或结果待核查，请进入发布队列处理。`
        : needsAuth
          ? `need attention (${needsAuth} waiting for DSphere Browser sign-in).`
          : `stopped safely or await URL verification in Publish Queue.`,
      target: 'queue'
    })
  }

  // 2. Unread comments & watch threshold alerts
  const unreadTotal = watches.reduce((sum, w) => sum + w.comments.filter((c) => !c.seen).length, 0)
  const erroredWatches = watches.filter((w) => !!w.error).length
  if (unreadTotal > 0) {
    items.push({
      id: 'unread-comments',
      tag: zh ? '评论' : 'Inbox',
      tone: 'inbox',
      highlight: zh ? `${unreadTotal} 条未读评论` : `${unreadTotal} unread comments`,
      text: zh
        ? `已在监测内容中采回，点击进入评论收件箱查看或通过 DSphere 回复。`
        : `collected from monitored posts. Open Comments Inbox to review or reply via DSphere.`,
      target: 'inbox'
    })
  }
  if (erroredWatches > 0) {
    items.push({
      id: 'watch-errors',
      tag: zh ? '监测' : 'Alert',
      tone: 'warn',
      highlight: zh ? `${erroredWatches} 个监测项暂停` : `${erroredWatches} monitors paused`,
      text: zh
        ? `最近一次采集受阻，当前展示 SQLite 中上次保存的样本。`
        : `hit a scraping issue; showing last saved SQLite samples.`,
      target: 'monitors'
    })
  }

  // 3. Top reach / growth platform from SQLite
  const topSlice = audience.slices.find((s) => s.value !== null && s.value > 0)
  if (topSlice && topSlice.value !== null) {
    const pName = platformDisplayName(topSlice.platform, locale)
    items.push({
      id: 'top-reach',
      tag: zh ? '声量' : 'Reach',
      tone: 'reach',
      highlight: `${pName} ${topSlice.value.toLocaleString()}`,
      text: zh
        ? topSlice.sharePct !== null
          ? `占全平台已采总量（${audience.total?.toLocaleString()}）的 ${topSlice.sharePct}%。`
          : `是目前已采集样本中表现最高的平台。`
        : topSlice.sharePct !== null
          ? `accounts for ${topSlice.sharePct}% of total observed reach (${audience.total?.toLocaleString()}).`
          : `leads observed reach across monitored accounts.`,
      target: 'monitors'
    })
  }

  // 4. Latest release distribution insight
  const latestRelease = releases[0]
  if (latestRelease && !latestRelease.isDraftOnly) {
    const topReleasePlatform = latestRelease.platforms.find((p) => p.reach !== null && p.reach > 0)
    if (topReleasePlatform && latestRelease.totalReach && latestRelease.totalReach > 0) {
      const share = Math.round(((topReleasePlatform.reach ?? 0) / latestRelease.totalReach) * 100)
      const pName = platformDisplayName(topReleasePlatform.platform, locale)
      items.push({
        id: 'release-leader',
        tag: zh ? '发布' : 'Release',
        tone: 'publish',
        highlight: `${pName} ${share}%`,
        text: zh
          ? `「${latestRelease.title.slice(0, 14)}」近半或主力数据来自 ${pName}（${topReleasePlatform.reach?.toLocaleString()} / ${latestRelease.totalReach.toLocaleString()}）。`
          : `drives ${share}% of "${latestRelease.title.slice(0, 22)}" (${topReleasePlatform.reach?.toLocaleString()} / ${latestRelease.totalReach.toLocaleString()}).`,
        target: 'queue'
      })
    } else {
      items.push({
        id: 'release-coverage',
        tag: zh ? '发布' : 'Publish',
        tone: 'publish',
        highlight: zh
          ? `${latestRelease.publishedCount}/${latestRelease.totalTargets} 平台已发布`
          : `${latestRelease.publishedCount}/${latestRelease.totalTargets} published`,
        text: zh
          ? `最近一期「${latestRelease.title.slice(0, 16)}」，${activeJobs.length > 0 ? `当前有 ${activeJobs.length} 条任务执行中。` : '可在内容监测中跟踪后续数据。'}`
          : `for "${latestRelease.title.slice(0, 22)}". ${activeJobs.length > 0 ? `${activeJobs.length} live right now.` : 'Add a monitor to track metrics.'}`,
        target: 'queue'
      })
    }
  }

  // 5. Highest engagement rate across accounts
  const engagedCards = accountCards
    .filter((c) => c.engagementRate !== null)
    .sort((a, b) => (b.engagementRate ?? 0) - (a.engagementRate ?? 0))
  if (engagedCards.length >= 1) {
    const best = engagedCards[0]
    const worst = engagedCards.length >= 2 ? engagedCards[engagedCards.length - 1] : null
    const bestName = platformDisplayName(best.account.platform, locale)
    items.push({
      id: 'engagement-rate',
      tag: zh ? '互动' : 'Engage',
      tone: 'engage',
      highlight: `${bestName} ${best.engagementRate}%`,
      text: zh
        ? worst && worst.account.id !== best.account.id
          ? `互动率最高；最低的是 ${platformDisplayName(worst.account.platform, locale)} ${worst.engagementRate}%。`
          : `当前实测互动率领先。`
        : worst && worst.account.id !== best.account.id
          ? `leads engagement rate; lowest is ${platformDisplayName(worst.account.platform, locale)} at ${worst.engagementRate}%.`
          : `leads observed engagement rate.`,
      target: 'monitors'
    })
  }

  // 6. Browser / binding / account readiness guidance (always fills up to useful operational density)
  const signedInCount = accounts.filter((a) => a.sessionStatus === 'signed-in').length
  if (!browserOnline || !boundEngineReady) {
    items.push({
      id: 'setup-readiness',
      tag: zh ? '环境' : 'Setup',
      tone: 'warn',
      highlight: !browserOnline
        ? zh
          ? 'DSphere 浏览器未连接'
          : 'DSphere Browser offline'
        : zh
          ? '自动化引擎未绑定'
          : 'Automation engine unbound',
      text: zh
        ? '连接 DSphere 浏览器并绑定本地智能体后，即可自动发布与定时采集各平台数据。'
        : 'Connect DSphere Browser and bind a local agent to automate publishing and metric collection.',
      target: 'browser'
    })
  } else if (accounts.length === 0) {
    items.push({
      id: 'no-accounts',
      tag: zh ? '账号' : 'Accounts',
      tone: 'info',
      highlight: zh ? '尚未添加社交账号' : 'No social accounts yet',
      text: zh
        ? '从 DSphere 工作门户同步或手动创建账号后，下方将展示各平台独立数据卡片。'
        : 'Sync from Work Portal or add accounts to populate per-platform cards below.',
      target: 'accounts'
    })
  } else if (items.length < 4) {
    items.push({
      id: 'account-status',
      tag: zh ? '账号' : 'Accounts',
      tone: 'info',
      highlight: zh
        ? `${signedInCount}/${accounts.length} 账号已验证登录`
        : `${signedInCount}/${accounts.length} verified`,
      text: zh
        ? watches.length > 0
          ? `已配置 ${watches.length} 个监测项，数据均通过 DSphere 浏览器实采并落盘 SQLite。`
          : '尚未添加监测项，前往内容监测可开始自动记录各平台播放、点赞与评论走势。'
        : watches.length > 0
          ? `${watches.length} active monitors persisting real DSphere observations to SQLite.`
          : 'Add a monitor to start recording platform views, likes, and comments in SQLite.',
      target: watches.length > 0 ? 'accounts' : 'monitors'
    })
  }

  return items.slice(0, 6)
}
