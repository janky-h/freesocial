import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { operation, scope, id } from '../../main/runtime/core/operation'
import { requireThat, transaction } from '../../main/runtime/core/storage'
import { readPlaybook } from '../playbook'
import { runLocalTriageForBrand } from '../triage'

export type PlatformMetricRollup = {
  platform: string
  metricKey: 'views' | 'reads' | 'likes' | 'saves' | 'comments'
  total: number | null
  sampledPosts: number
  missingPosts: number
  lastObservedAt: number | null
}

export type VelocityPoint = {
  checkpoint: '+2h' | '+24h' | '+72h' | '+7d'
  postValue: number | null
  medianValue: number | null
}

export type NeedsYouItem = {
  id: string
  severity: 'critical' | 'warn' | 'lead'
  kind: 'risk-comment' | 'auth-wall' | 'uncertain-delivery' | 'lead-comments' | 'stale-session'
  accountId: string
  platform: string
  accountLabel: string
  title: string
  detail: string
  actionPage: 'inbox' | 'queue' | 'accounts'
  at: number
}

export type PlaybookStepLog = {
  key: string
  label: string
  status: 'done' | 'skipped' | 'gate'
  detail: string
  at: number
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback
  try {
    const parsed = JSON.parse(String(raw))
    if (parsed === null || parsed === undefined) return fallback
    if (Array.isArray(fallback) && !Array.isArray(parsed)) return fallback
    return parsed as T
  } catch {
    return fallback
  }
}

function numericMetric(metrics: Record<string, unknown>, key: string): number | null {
  const val = metrics[key]
  return typeof val === 'number' && Number.isFinite(val) ? val : null
}

function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2)
}

function buildOverview(db: import('node:sqlite').DatabaseSync, brand: string, days: number) {
  const now = Date.now()
  const cutoff = now - days * 86_400_000
  const playbook = readPlaybook(db, brand)

  // Latest sample per post watch (strictly committed DSphere scrapes in SQLite)
  const postWatches = db
    .prepare(
      `SELECT w.id, w.account, w.url, a.platform, a.label AS account_label,
              s.at AS observed_at, s.metrics, s.partial
       FROM watches w
       JOIN accounts a ON a.brand = w.brand AND a.id = w.account
       LEFT JOIN samples s ON s.id = (
         SELECT s2.id FROM samples s2 WHERE s2.watch = w.id ORDER BY s2.at DESC LIMIT 1
       )
       WHERE w.brand = ? AND w.kind = 'post'`
    )
    .all(brand) as Array<{
    id: string
    account: string
    url: string
    platform: string
    account_label: string
    observed_at: number | null
    metrics: string | null
    partial: number | null
  }>

  // Keep incompatible platform metric types strictly separate (never sum views + reads!)
  const metricSpec: Record<string, PlatformMetricRollup['metricKey']> = {
    douyin: 'views',
    tiktok: 'views',
    'weixin-official': 'reads',
    xiaohongshu: 'likes',
    facebook: 'likes'
  }

  const byPlatform = new Map<string, PlatformMetricRollup>()
  for (const row of postWatches) {
    if (row.observed_at !== null && row.observed_at < cutoff) continue
    const metricKey = metricSpec[row.platform] ?? 'likes'
    const current = byPlatform.get(row.platform) ?? {
      platform: row.platform,
      metricKey,
      total: null,
      sampledPosts: 0,
      missingPosts: 0,
      lastObservedAt: null
    }
    const parsed = row.metrics ? parseJson<Record<string, unknown>>(row.metrics, {}) : {}
    const val = numericMetric(parsed, metricKey)
    if (val === null) {
      current.missingPosts += 1
    } else {
      current.total = (current.total ?? 0) + val
      current.sampledPosts += 1
    }
    if (row.observed_at !== null) {
      current.lastObservedAt = Math.max(current.lastObservedAt ?? 0, row.observed_at)
    }
    byPlatform.set(row.platform, current)
  }

  // Content Pillar Attribution (from campaigns + linked deliveries / watches)
  const campaigns = db
    .prepare('SELECT id, title, pillar, updated_at FROM campaigns WHERE brand=?')
    .all(brand) as Array<{ id: string; title: string; pillar: string; updated_at: number }>

  const pillarCounts = new Map<string, { pillar: string; campaigns: number; variants: number }>()
  for (const p of playbook.pillars) {
    pillarCounts.set(p.name, { pillar: p.name, campaigns: 0, variants: 0 })
  }
  const variantCounts = db
    .prepare(
      `SELECT campaign_id, COUNT(*) AS cnt FROM campaign_variants WHERE brand=? GROUP BY campaign_id`
    )
    .all(brand) as Array<{ campaign_id: string; cnt: number }>
  const variantMap = new Map(variantCounts.map((r) => [r.campaign_id, Number(r.cnt)]))
  for (const c of campaigns) {
    const key = c.pillar || 'Unassigned'
    const entry = pillarCounts.get(key) ?? { pillar: key, campaigns: 0, variants: 0 }
    entry.campaigns += 1
    entry.variants += variantMap.get(c.id) ?? 0
    pillarCounts.set(key, entry)
  }

  // Golden-Window Velocity (+2h, +24h, +72h, +7d) computed purely from real SQLite samples
  const allSamples = db
    .prepare(
      `SELECT s.watch, s.at, s.metrics, w.url, a.platform, a.label AS account_label
       FROM samples s
       JOIN watches w ON w.id = s.watch
       JOIN accounts a ON a.brand = w.brand AND a.id = w.account
       WHERE w.brand = ? AND w.kind = 'post'
       ORDER BY s.watch, s.at ASC`
    )
    .all(brand) as Array<{
    watch: string
    at: number
    metrics: string
    url: string
    platform: string
    account_label: string
  }>

  const byWatch = new Map<string, typeof allSamples>()
  for (const s of allSamples) {
    const list = byWatch.get(s.watch) ?? []
    list.push(s)
    byWatch.set(s.watch, list)
  }

  const checkpoints: Array<['+2h' | '+24h' | '+72h' | '+7d', number]> = [
    ['+2h', 2 * 3600_000],
    ['+24h', 24 * 3600_000],
    ['+72h', 72 * 3600_000],
    ['+7d', 168 * 3600_000]
  ]

  let featuredWatch: { url: string; platform: string; accountLabel: string; metricKey: string } | null =
    null
  const watchTrajectories: Array<{
    watch: string
    url: string
    platform: string
    accountLabel: string
    metricKey: string
    values: Array<number | null>
    latestAt: number
  }> = []

  for (const [watchId, list] of byWatch) {
    if (!list.length) continue
    const firstAt = list[0].at
    const mKey = metricSpec[list[0].platform] ?? 'likes'
    const vals = checkpoints.map(([, offset], idx) => {
      const target = firstAt + offset
      const candidates = list.filter((s) => s.at <= target + 6 * 3600_000)
      const pick = idx === 0 ? list[0] : candidates[candidates.length - 1]
      if (!pick) return null
      return numericMetric(parseJson<Record<string, unknown>>(pick.metrics, {}), mKey)
    })
    watchTrajectories.push({
      watch: watchId,
      url: list[0].url,
      platform: list[0].platform,
      accountLabel: list[0].account_label,
      metricKey: mKey,
      values: vals,
      latestAt: list[list.length - 1].at
    })
  }
  watchTrajectories.sort((a, b) => b.latestAt - a.latestAt)
  const latestTraj = watchTrajectories[0]
  const velocity: VelocityPoint[] = checkpoints.map(([checkpoint], idx) => {
    const peerVals = watchTrajectories
      .filter((t) => !latestTraj || t.platform === latestTraj.platform)
      .map((t) => t.values[idx])
      .filter((v): v is number => v !== null)
    return {
      checkpoint,
      postValue: latestTraj ? latestTraj.values[idx] : null,
      medianValue: median(peerVals)
    }
  })
  if (latestTraj) {
    featuredWatch = {
      url: latestTraj.url,
      platform: latestTraj.platform,
      accountLabel: latestTraj.accountLabel,
      metricKey: latestTraj.metricKey
    }
  }

  // Needs You priority stack for Today Command Center
  const needsYou: NeedsYouItem[] = []
  const blockedDeliveries = db
    .prepare(
      `SELECT d.id, d.state, d.account, d.due, d.created, a.platform, a.label, r.title
       FROM deliveries d
       JOIN accounts a ON a.brand = d.brand AND a.id = d.account
       JOIN revisions r ON r.brand = d.brand AND r.id = d.doc AND r.revision = d.revision
       WHERE d.brand = ? AND d.state IN ('needs_user','uncertain','blocked')
       ORDER BY d.created DESC LIMIT 6`
    )
    .all(brand) as Array<{
    id: string
    state: string
    account: string
    due: number
    created: number
    platform: string
    label: string
    title: string
  }>

  for (const d of blockedDeliveries) {
    needsYou.push({
      id: `delivery:${d.id}`,
      severity: d.state === 'uncertain' ? 'critical' : 'warn',
      kind: d.state === 'uncertain' ? 'uncertain-delivery' : 'auth-wall',
      accountId: d.account,
      platform: d.platform,
      accountLabel: d.label,
      title: d.title || d.label,
      detail:
        d.state === 'needs_user'
          ? 'Paused for DSphere sign-in verification before submission'
          : d.state === 'uncertain'
            ? 'Unconfirmed external outcome — verify read-only before retrying'
            : 'Blocked before dispatch — inspect account or engine',
      actionPage: 'queue',
      at: d.created
    })
  }

  const urgentComments = db
    .prepare(
      `SELECT c.watch, c.key, c.author, c.body, c.firstSeen, t.category,
              a.id AS account_id, a.platform, a.label
       FROM comments c
       JOIN watches w ON w.id = c.watch
       JOIN accounts a ON a.brand = w.brand AND a.id = w.account
       JOIN comment_triages t
         ON t.brand = w.brand AND t.watch_id = c.watch AND t.comment_key = c.key
       WHERE w.brand = ? AND c.seen = 0 AND t.category IN ('risk','lead')
       ORDER BY CASE t.category WHEN 'risk' THEN 0 ELSE 1 END, c.firstSeen DESC LIMIT 6`
    )
    .all(brand) as Array<{
    watch: string
    key: string
    author: string
    body: string
    firstSeen: number
    category: 'risk' | 'lead'
    account_id: string
    platform: string
    label: string
  }>

  for (const cm of urgentComments) {
    needsYou.push({
      id: `comment:${cm.watch}:${cm.key}`,
      severity: cm.category === 'risk' ? 'critical' : 'lead',
      kind: cm.category === 'risk' ? 'risk-comment' : 'lead-comments',
      accountId: cm.account_id,
      platform: cm.platform,
      accountLabel: cm.label,
      title: `${cm.author || 'Reader'}`,
      detail: cm.body.slice(0, 140),
      actionPage: 'inbox',
      at: cm.firstSeen
    })
  }

  // Due Today deliveries
  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)
  const endOfDay = startOfDay.getTime() + 86_400_000
  const dueToday = (
    db
      .prepare(
        `SELECT d.id, d.account, d.engine, d.mode, d.state, d.due, a.platform, a.label, r.title
         FROM deliveries d
         JOIN accounts a ON a.brand = d.brand AND a.id = d.account
         JOIN revisions r ON r.brand = d.brand AND r.id = d.doc AND r.revision = d.revision
         WHERE d.brand = ? AND d.due >= ? AND d.due < ? AND d.state NOT IN ('cancelled')
         ORDER BY d.due ASC`
      )
      .all(brand, startOfDay.getTime(), endOfDay) as Array<Record<string, unknown>>
  ).map((r) => ({
    id: String(r.id),
    accountId: String(r.account),
    platform: String(r.platform),
    accountLabel: String(r.label),
    engine: String(r.engine),
    mode: String(r.mode),
    state: String(r.state),
    due: Number(r.due),
    title: String(r.title)
  }))

  // Triage counts
  const triageRows = db
    .prepare(
      `SELECT t.category, COUNT(*) AS cnt,
              SUM(CASE WHEN c.seen = 1 THEN 1 ELSE 0 END) AS seen_cnt
       FROM comment_triages t
       JOIN comments c ON c.watch = t.watch_id AND c.key = t.comment_key
       WHERE t.brand = ?
       GROUP BY t.category`
    )
    .all(brand) as Array<{ category: string; cnt: number; seen_cnt: number }>

  const triageCounts: Record<string, { total: number; repliedOrRead: number }> = {}
  for (const r of triageRows) {
    triageCounts[r.category] = { total: Number(r.cnt), repliedOrRead: Number(r.seen_cnt) }
  }

  // Verified publications in range
  const verifiedPubs = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM deliveries
           WHERE brand=? AND mode='publish' AND state='verified' AND created >= ?`
        )
        .get(brand, cutoff) as { n: number }
    ).n
  )

  return {
    days,
    generatedAt: now,
    platformRollups: Array.from(byPlatform.values()),
    pillarAttribution: Array.from(pillarCounts.values()),
    featuredWatch,
    velocity,
    needsYou,
    dueToday,
    triageCounts,
    verifiedPubs,
    totalCampaigns: campaigns.length
  }
}

function defaultPlaybooksForBrand(brand: string) {
  return [
    {
      templateKey: 'morning-briefing',
      name: 'Morning Operations Briefing',
      scheduleHhmm: '08:30',
      steps: [
        'Check DSphere Browser & account sessions (read-only)',
        'Aggregate confirmed Account Center SQLite snapshots',
        'Run local AI intent & risk triage on unread comments',
        'Match Brand Playbook FAQs for lead & risk comments',
        'HALT: Human Approval Gate in Dashboard · Today'
      ]
    },
    {
      templateKey: 'trend-to-campaign',
      name: 'Trend & Benchmark-to-Campaign Pitch',
      scheduleHhmm: '09:00',
      steps: [
        'Read latest committed Trend snapshots from SQLite',
        'Read isolated Competitor Benchmark breakout posts',
        'Score alignment against Brand Playbook pillars',
        'HALT: Operator selects an angle to create Campaign brief'
      ]
    },
    {
      templateKey: 'golden-window',
      name: 'Post-Publish Golden-Window Tracker',
      scheduleHhmm: '',
      steps: [
        'Scan verified publications from last 7 days in SQLite',
        'Compute +2h / +24h / +72h / +7d velocity vs account median',
        'Flag breakout posts (>2x median) locally',
        'HALT: Local notification only (no outbound actions)'
      ]
    }
  ].map((tpl) => ({ ...tpl, brand }))
}

function ensurePlaybooksSeeded(db: import('node:sqlite').DatabaseSync, brand: string) {
  const existing = db
    .prepare('SELECT COUNT(*) AS n FROM operator_playbooks WHERE brand=?')
    .get(brand) as { n: number }
  if (Number(existing.n) > 0) return
  transaction(db, () => {
    for (const tpl of defaultPlaybooksForBrand(brand)) {
      db.prepare(
        `INSERT OR IGNORE INTO operator_playbooks
         (id, brand, template_key, name, enabled, schedule_hhmm, engine, config_json, last_run_at, last_status, last_summary)
         VALUES (?,?,?,?,0,?,'',?,NULL,'','')`
      ).run(
        randomUUID(),
        brand,
        tpl.templateKey,
        tpl.name,
        tpl.scheduleHhmm,
        JSON.stringify({ steps: tpl.steps })
      )
    }
  })
}

export const analyticsOps = {
  'analytics.overview': operation(
    z.strictObject({ ...scope, days: z.number().int().min(1).max(365).default(30) }),
    (c, { brand, days }) => buildOverview(c.db, brand, days)
  ),

  'analytics.benchmarks': operation(z.strictObject(scope), (c, { brand }) => {
    const accounts = c.db
      .prepare('SELECT * FROM benchmark_accounts WHERE brand=? ORDER BY created_at DESC')
      .all(brand) as Array<Record<string, unknown>>
    const posts = c.db
      .prepare('SELECT * FROM benchmark_posts WHERE brand=? ORDER BY observed_at DESC LIMIT 60')
      .all(brand) as Array<Record<string, unknown>>
    return {
      accounts: accounts.map((a) => ({
        id: String(a.id),
        platform: String(a.platform),
        label: String(a.label),
        handle: String(a.handle),
        url: String(a.url),
        notes: String(a.notes),
        createdAt: Number(a.created_at)
      })),
      posts: posts.map((p) => ({
        id: String(p.id),
        benchmarkId: String(p.benchmark_id),
        title: String(p.title),
        url: String(p.url),
        metrics: parseJson<Record<string, number | string | null>>(p.metrics_json, {}),
        hookTag: String(p.hook_tag),
        observedAt: Number(p.observed_at),
        source: String(p.source)
      }))
    }
  }),

  'analytics.addBenchmark': operation(
    z.strictObject({
      ...scope,
      platform: z.string().min(1).max(40),
      label: z.string().trim().min(1).max(120),
      handle: z.string().trim().max(120).default(''),
      url: z.string().trim().max(2048).default(''),
      notes: z.string().max(600).default('')
    }),
    (c, input) => {
      const benchId = randomUUID()
      const now = Date.now()
      c.db
        .prepare(
          'INSERT INTO benchmark_accounts(id, brand, platform, label, handle, url, notes, created_at) VALUES(?,?,?,?,?,?,?,?)'
        )
        .run(
          benchId,
          input.brand,
          input.platform,
          input.label,
          input.handle,
          input.url,
          input.notes,
          now
        )
      c.changed()
      return { id: benchId, createdAt: now }
    }
  ),

  'analytics.deleteBenchmark': operation(
    z.strictObject({ ...scope, id }),
    (c, { brand, id: benchId }) => {
      const exists = c.db
        .prepare('SELECT 1 FROM benchmark_accounts WHERE brand=? AND id=?')
        .get(brand, benchId)
      requireThat(exists, 'forbidden')
      c.db.prepare('DELETE FROM benchmark_accounts WHERE brand=? AND id=?').run(brand, benchId)
      c.changed()
      return { deleted: benchId }
    }
  ),

  // Strictly requires dsphere-agent provenance; kept isolated from owned account totals.
  'analytics.recordBenchmarkPost': operation(
    z.strictObject({
      ...scope,
      benchmarkId: id,
      title: z.string().trim().min(1).max(240),
      url: z.string().trim().max(2048).default(''),
      metrics: z.record(z.string(), z.union([z.number(), z.string(), z.null()])).default({}),
      hookTag: z.string().trim().max(60).default(''),
      source: z.literal('dsphere-agent')
    }),
    (c, input) => {
      const exists = c.db
        .prepare('SELECT 1 FROM benchmark_accounts WHERE brand=? AND id=?')
        .get(input.brand, input.benchmarkId)
      requireThat(exists, 'forbidden')
      const postId = randomUUID()
      const now = Date.now()
      c.db
        .prepare(
          `INSERT INTO benchmark_posts(id, brand, benchmark_id, title, url, metrics_json, hook_tag, observed_at, source)
           VALUES (?,?,?,?,?,?,?,?,?)`
        )
        .run(
          postId,
          input.brand,
          input.benchmarkId,
          input.title,
          input.url,
          JSON.stringify(input.metrics),
          input.hookTag,
          now,
          input.source
        )
      c.changed()
      return { id: postId, observedAt: now }
    }
  ),

  'analytics.exportReport': operation(
    z.strictObject({
      ...scope,
      days: z.number().int().min(1).max(365).default(30),
      locale: z.enum(['en', 'zh-CN']).default('en'),
      saveToFolder: z.boolean().default(false)
    }),
    async (c, { brand, days, locale, saveToFolder }) => {
      const brandRow = c.db.prepare('SELECT name FROM brands WHERE id=?').get(brand) as
        { name: string } | undefined
      requireThat(brandRow, 'forbidden')
      const overview = buildOverview(c.db, brand, days)
      const zh = locale === 'zh-CN'
      const lines: string[] = [
        zh
          ? `# ${brandRow.name} · 社交运营复盘报告（近 ${days} 天）`
          : `# ${brandRow.name} · Social Media Operations Review (${days} Days)`,
        '',
        zh
          ? `> 数据来源：仅读取本地 SQLite 中经 DSphere 浏览器实采并提交的记录。不同平台指标口径分开统计；缺失字段以 \`—\` 表示，不推断为 0。不含任何密钥或浏览器凭据。`
          : `> Provenance: Generated strictly from committed local SQLite observations collected via DSphere Browser. Incompatible platform metrics are never summed; missing counts appear as \`—\`, never \`0\`. Zero secrets or browser credentials included.`,
        '',
        zh ? `## 1. 核心概览` : `## 1. Executive Summary`,
        `- ${zh ? '已核实发布数' : 'Verified publications'}: **${overview.verifiedPubs}**`,
        `- ${zh ? '活跃内容企划数' : 'Active campaigns'}: **${overview.totalCampaigns}**`,
        `- ${zh ? '待处理事项（Needs You）' : 'Open Needs You items'}: **${overview.needsYou.length}**`,
        '',
        zh ? `## 2. 分平台实采指标（口径隔离）` : `## 2. Platform Metrics (Separated by Definition)`,
        ''
      ]
      if (overview.platformRollups.length === 0) {
        lines.push(
          zh
            ? '_所选时间范围内暂无已提交的贴文实采样本。_'
            : '_No committed post samples available in the selected window._'
        )
      } else {
        lines.push(
          zh
            ? '| 平台 | 指标口径 | 汇总值 | 已采样本 | 缺失样本 |'
            : '| Platform | Metric | Total | Sampled | Missing |',
          '|---|---|---|---|---|'
        )
        for (const r of overview.platformRollups) {
          lines.push(
            `| ${r.platform} | ${r.metricKey} | ${r.total === null ? '—' : r.total.toLocaleString()} | ${r.sampledPosts} | ${r.missingPosts} |`
          )
        }
      }
      lines.push('', zh ? `## 3. 内容栏目分布` : `## 3. Content Pillar Mix`, '')
      for (const p of overview.pillarAttribution) {
        lines.push(
          `- **${p.pillar}**: ${p.campaigns} ${zh ? '个企划' : 'campaigns'} / ${p.variants} ${zh ? '条渠道适配' : 'channel variants'}`
        )
      }
      lines.push('', zh ? `## 4. 评论意向分诊统计` : `## 4. Audience Triage Summary`, '')
      const triageKeys = Object.keys(overview.triageCounts)
      if (!triageKeys.length) {
        lines.push(zh ? '_暂无已分诊评论。_' : '_No triaged comments yet._')
      } else {
        for (const k of triageKeys) {
          const item = overview.triageCounts[k]
          lines.push(
            `- **${k}**: ${item.total} (${item.repliedOrRead} ${zh ? '已读/已回复' : 'read/replied'})`
          )
        }
      }

      const markdown = lines.join('\n')
      let savedPath = ''
      if (saveToFolder) {
        const folder = await c.ports.selectFolder()
        if (folder) {
          const fileName = `FreeSocial-Report-${days}d-${new Date().toISOString().slice(0, 10)}.md`
          savedPath = join(folder, fileName)
          await writeFile(savedPath, markdown, 'utf8')
        }
      }
      return { markdown, savedPath, generatedAt: overview.generatedAt }
    }
  ),

  'schedule.slotsList': operation(z.strictObject(scope), (c, { brand }) => {
    const rows = c.db
      .prepare(
        `SELECT s.*, a.platform, a.label AS account_label
         FROM schedule_slots s
         JOIN accounts a ON a.brand = s.brand AND a.id = s.account_id
         WHERE s.brand = ?
         ORDER BY s.weekday ASC, s.time_hhmm ASC`
      )
      .all(brand) as Array<Record<string, unknown>>
    return rows.map((r) => ({
      id: String(r.id),
      accountId: String(r.account_id),
      platform: String(r.platform),
      accountLabel: String(r.account_label),
      weekday: Number(r.weekday),
      timeHhmm: String(r.time_hhmm),
      label: String(r.label),
      enabled: Boolean(r.enabled)
    }))
  }),

  'schedule.slotsSave': operation(
    z.strictObject({
      ...scope,
      accountId: id,
      weekday: z.number().int().min(0).max(6),
      timeHhmm: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      label: z.string().max(80).default('')
    }),
    (c, { brand, accountId, weekday, timeHhmm, label }) => {
      const acc = c.db.prepare('SELECT id FROM accounts WHERE brand=? AND id=?').get(brand, accountId)
      requireThat(acc, 'forbidden')
      const slotId = randomUUID()
      c.db
        .prepare(
          'INSERT INTO schedule_slots(id, brand, account_id, weekday, time_hhmm, label, enabled, created_at) VALUES(?,?,?,?,?,?,1,?)'
        )
        .run(slotId, brand, accountId, weekday, timeHhmm, label, Date.now())
      c.changed()
      return { id: slotId }
    }
  ),

  'schedule.slotsDelete': operation(z.strictObject({ ...scope, id }), (c, { brand, id: slotId }) => {
    const exists = c.db.prepare('SELECT 1 FROM schedule_slots WHERE brand=? AND id=?').get(brand, slotId)
    requireThat(exists, 'forbidden')
    c.db.prepare('DELETE FROM schedule_slots WHERE brand=? AND id=?').run(brand, slotId)
    c.changed()
    return { deleted: slotId }
  }),

  // Computes the next open local-time slot for each requested account (never approves or schedules automatically).
  'schedule.autoSlot': operation(
    z.strictObject({
      ...scope,
      accountIds: z.array(id).min(1).max(20),
      after: z.number().int().positive().optional()
    }),
    (c, { brand, accountIds, after }) => {
      const baseMs = after ?? Date.now() + 15 * 60_000
      const suggestions: Array<{ accountId: string; suggestedAt: number | null; slotLabel: string }> = []
      for (const accountId of accountIds) {
        const slots = c.db
          .prepare(
            'SELECT weekday, time_hhmm, label FROM schedule_slots WHERE brand=? AND account_id=? AND enabled=1'
          )
          .all(brand, accountId) as Array<{ weekday: number; time_hhmm: string; label: string }>
        if (!slots.length) {
          suggestions.push({ accountId, suggestedAt: null, slotLabel: '' })
          continue
        }
        const booked = new Set(
          (
            c.db
              .prepare(
                "SELECT due FROM deliveries WHERE brand=? AND account=? AND state IN ('scheduled','preparing')"
              )
              .all(brand, accountId) as Array<{ due: number }>
          ).map((r) => Math.floor(Number(r.due) / 60_000))
        )
        let best: { at: number; label: string } | null = null
        const startDay = new Date(baseMs)
        startDay.setHours(0, 0, 0, 0)
        for (let offset = 0; offset < 21 && !best; offset++) {
          const day = new Date(startDay.getTime() + offset * 86_400_000)
          const wd = day.getDay()
          for (const sl of slots) {
            if (sl.weekday !== wd) continue
            const [hh, mm] = sl.time_hhmm.split(':').map(Number)
            const candidate = new Date(
              day.getFullYear(),
              day.getMonth(),
              day.getDate(),
              hh,
              mm,
              0,
              0
            ).getTime()
            if (candidate <= baseMs) continue
            if (booked.has(Math.floor(candidate / 60_000))) continue
            if (!best || candidate < best.at) best = { at: candidate, label: sl.label || sl.time_hhmm }
          }
        }
        suggestions.push({
          accountId,
          suggestedAt: best?.at ?? null,
          slotLabel: best?.label ?? ''
        })
      }
      return suggestions
    }
  ),

  'playbooks.list': operation(z.strictObject(scope), (c, { brand }) => {
    ensurePlaybooksSeeded(c.db, brand)
    const rows = c.db
      .prepare('SELECT * FROM operator_playbooks WHERE brand=? ORDER BY rowid ASC')
      .all(brand) as Array<Record<string, unknown>>
    const runs = c.db
      .prepare('SELECT * FROM playbook_runs WHERE brand=? ORDER BY started_at DESC LIMIT 20')
      .all(brand) as Array<Record<string, unknown>>
    return {
      playbooks: rows.map((r) => {
        const cfg = parseJson<{ steps?: string[] }>(r.config_json, {})
        return {
          id: String(r.id),
          templateKey: String(r.template_key),
          name: String(r.name),
          enabled: Boolean(r.enabled),
          scheduleHhmm: String(r.schedule_hhmm),
          engine: String(r.engine),
          steps: cfg.steps ?? [],
          lastRunAt:
            r.last_run_at === null || r.last_run_at === undefined ? null : Number(r.last_run_at),
          lastStatus: String(r.last_status),
          lastSummary: String(r.last_summary)
        }
      }),
      runs: runs.map((r) => ({
        id: String(r.id),
        playbookId: String(r.playbook_id),
        startedAt: Number(r.started_at),
        finishedAt: r.finished_at === null || r.finished_at === undefined ? null : Number(r.finished_at),
        status: String(r.status),
        steps: parseJson<PlaybookStepLog[]>(r.steps_json, []),
        summary: String(r.summary)
      }))
    }
  }),

  'playbooks.save': operation(
    z.strictObject({
      ...scope,
      id,
      enabled: z.boolean(),
      scheduleHhmm: z.string().max(10).default(''),
      engine: z.string().max(120).default('')
    }),
    (c, { brand, id: pbId, enabled, scheduleHhmm, engine: engineKey }) => {
      const exists = c.db
        .prepare('SELECT 1 FROM operator_playbooks WHERE brand=? AND id=?')
        .get(brand, pbId)
      requireThat(exists, 'forbidden')
      c.db
        .prepare(
          'UPDATE operator_playbooks SET enabled=?, schedule_hhmm=?, engine=? WHERE brand=? AND id=?'
        )
        .run(Number(enabled), scheduleHhmm, engineKey, brand, pbId)
      c.changed()
      return { ok: true }
    }
  ),

  // Executes bounded local/read-only workflow steps and ALWAYS halts cleanly before any external write.
  'playbooks.run': operation(z.strictObject({ ...scope, id }), async (c, { brand, id: pbId }) => {
    ensurePlaybooksSeeded(c.db, brand)
    const pb = c.db
      .prepare('SELECT * FROM operator_playbooks WHERE brand=? AND id=?')
      .get(brand, pbId) as Record<string, unknown> | undefined
    requireThat(pb, 'forbidden')

    const runId = randomUUID()
    const startedAt = Date.now()
    const templateKey = String(pb.template_key)
    const steps: PlaybookStepLog[] = []

    if (templateKey === 'morning-briefing') {
      const browser = await c.ports.detect(c.signal).catch(() => ({ status: 'offline', instances: [] }))
      steps.push({
        key: 'browser',
        label: 'Check DSphere Browser readiness',
        status: 'done',
        detail: `${browser.instances.length} online instance(s) · read-only`,
        at: Date.now()
      })
      const triage = runLocalTriageForBrand(c.db, brand, String(pb.engine || 'local-rules'))
      steps.push({
        key: 'triage',
        label: 'Local AI intent & risk triage',
        status: 'done',
        detail: `Classified ${triage.triaged} SQLite comments (0 browser writes)`,
        at: Date.now()
      })
      const overview = buildOverview(c.db, brand, 7)
      steps.push({
        key: 'gate',
        label: 'Human Approval Gate',
        status: 'gate',
        detail: `Paused with ${overview.needsYou.length} Needs You items and ${overview.dueToday.length} due today. No post or reply was submitted.`,
        at: Date.now()
      })
    } else if (templateKey === 'trend-to-campaign') {
      const trends = Number(
        (
          c.db.prepare('SELECT COUNT(*) AS n FROM platform_trend_samples WHERE brand=?').get(brand) as {
            n: number
          }
        ).n
      )
      const benchmarks = Number(
        (
          c.db.prepare('SELECT COUNT(*) AS n FROM benchmark_posts WHERE brand=?').get(brand) as {
            n: number
          }
        ).n
      )
      const playbook = readPlaybook(c.db, brand)
      steps.push({
        key: 'sources',
        label: 'Read committed Trends & Benchmarks from SQLite',
        status: 'done',
        detail: `${trends} trend snapshots · ${benchmarks} benchmark posts`,
        at: Date.now()
      })
      steps.push({
        key: 'score',
        label: 'Align against Brand Playbook pillars',
        status: 'done',
        detail: `Playbook v${playbook.revision} (${playbook.pillars.length} pillars)`,
        at: Date.now()
      })
      steps.push({
        key: 'gate',
        label: 'Human Approval Gate',
        status: 'gate',
        detail: 'Paused for operator angle selection in Campaigns. Zero auto-created deliveries.',
        at: Date.now()
      })
    } else {
      const overview = buildOverview(c.db, brand, 7)
      steps.push({
        key: 'velocity',
        label: 'Compute Golden-Window velocity from SQLite',
        status: 'done',
        detail: `${overview.verifiedPubs} verified posts evaluated across ${overview.platformRollups.length} platform(s)`,
        at: Date.now()
      })
      steps.push({
        key: 'gate',
        label: 'Human Approval Gate',
        status: 'gate',
        detail: 'Local alerts updated. Zero outbound actions permitted.',
        at: Date.now()
      })
    }

    const finishedAt = Date.now()
    const summary = steps[steps.length - 1]?.detail ?? 'Completed up to human approval gate'
    transaction(c.db, () => {
      c.db
        .prepare(
          `INSERT INTO playbook_runs(id, brand, playbook_id, started_at, finished_at, status, steps_json, summary)
             VALUES (?,?,?,?,?,'awaiting-approval',?,?)`
        )
        .run(runId, brand, pbId, startedAt, finishedAt, JSON.stringify(steps), summary)
      c.db
        .prepare(
          `UPDATE operator_playbooks SET last_run_at=?, last_status='awaiting-approval', last_summary=?
             WHERE brand=? AND id=?`
        )
        .run(finishedAt, summary, brand, pbId)
    })
    c.changed()
    return { id: runId, status: 'awaiting-approval' as const, steps, summary }
  })
}
