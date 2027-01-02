import { briefingFeature, dueBriefings } from './briefing'
import { scheduleCheckpoints, revokeReads, claimRead, dueCheckpoint } from './checkpoints'
import { replyJobId, replyDraftLane, replySteps, type ReportReply } from '../../shared/replyProgress'
import { channelFor, channelProblem } from '../../shared/channels'
import {
  centerPreset,
  syncJobId,
  syncSteps,
  postSyncJobId,
  postSyncSteps
} from '../../shared/accountCenter'
import { readRoutes } from '../../shared/sources'
import { link, sum } from './binding'
import { randomUUID } from 'node:crypto'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, extname } from 'node:path'
import { z } from 'zod'
import { briefKey, id, operation, scope, type Context } from '../../main/runtime/core/operation'
import { Issue, pref, requireThat, setPref, transaction } from '../../main/runtime/core/storage'
import { traceDeliveryStep } from '../../main/runtime/core/trace'
import { current } from '../studio'
import { assertCompliant } from '../playbook'
import { campaignOwned } from '../campaigns/links'
import { listAccounts } from '../workspaces'
import {
  buildSessionPublishTranscript,
  readContentSession,
  resolveSessionArtifactSelection,
  stageSessionCover,
  stageSessionMedia,
  type ContentSessionDetail
} from '../content'
import { platforms } from '../../shared/catalog'
import { startSyncPreview, type ReportPreview, type ReportOpen } from './openPreview'
import { checkWorkAccess, openAccount } from './openAccount'
import type { QueueMeta } from '../../main/runtime/core/queue'
import { engine, engineId, planner, type Engine } from './engine'
import { publish, monitor, verify, replyToPost, postPath, type Site, type Observation } from './browser'
import type { ApprovalTarget, Invoke } from './ports'
import {
  centerAddress,
  captureProfile,
  verifyDouyinSelf,
  readProfile,
  reviewProfile,
  savedProfiles
} from './accountCenter'
import {
  scheduleInput,
  scheduleFor,
  setSchedule,
  assertCurrent,
  verifyScheduledProfile,
  verifyReference,
  runScheduledSync,
  type Schedule
} from './accountSchedule'
import { discoveryLink, listingReading, publishedPosts, savedPostComments } from './posts'
import { dayRange, profileDays, watchDays } from './dailyHistory'
import { withPostOpenRecovery, waitForBoundBrowser } from './postOpen'
import { generateReply, replyPost } from './replyDraft'
import { refreshSessions, statusFor } from './accountSession'
import { runDuePlatformTrend, trendOps } from './platformTrends'
import type { AutomationBinding, JobStep, Locale, SessionStatus } from '../../shared/types'
export type Link = {
  platform: string
  handle: string
  instance: string
  accountId: string
  appId: string
  baseName: string | null
  token: string | null
  pending: string | null
  label: string
  bindingKind?: 'work' | 'local'
}
type Plan = {
  id: string
  brand: string
  account: string
  engine: string
  identity: string
  binding: string
}
type Job = Plan & {
  doc: string
  revision: number
  state: string
  instance: string
  due: number
  reference: string | null
  evidence: string | null
  error: string | null
  created: number
  attempt: number | null
  batch_id: string | null
  mode: string
  progress?: string | null
}
type Watch = Plan & {
  anchor: string | null
  url: string
  kind: 'post' | 'trend' | 'account'
  interval: number
  due: number | null
  error: string | null
  threshold: number | null
  workflow_id: string | null
  alert_metric: string | null
}
const key = { ...scope, id }
const mode = z.enum(['post', 'trend', 'account'])
const deliveryMode = z.enum(['publish', 'draft'])
const alertMetric = z.enum(['likes', 'views', 'reads', 'comments', 'shares', 'saves']).nullable()
const interval = z.union([z.literal(0), z.literal(1), z.literal(24)])
const url = z.string().url().max(1024)
const threshold = z.number().int().min(1).max(1e9).nullable()
function safeHandle(handle: string, allowSpaces = false) {
  const clean = handle.normalize('NFKC').replace(/^@/, '').trim()
  if (!clean || clean.length > 120) return null
  if (/[\p{Cc}/\\?#&%:@'"<>`]|^\.+|\.\./u.test(clean)) return null
  if (!allowSpaces && /\s/.test(clean)) return null
  return clean
}
export function siteFor(l: Link): Site {
  if (!l.handle) l = { ...l, handle: l.label }
  const user = l.handle.replace(/^@/, '').toLowerCase()
  const accountId = l.accountId || undefined
  if (l.platform === 'mastodon' && /^[a-z0-9_]+@mastodon\.social$/.test(user)) {
    return {
      origin: 'https://mastodon.social',
      url: 'https://mastodon.social/publish',
      profile: '/@' + user.split('@')[0],
      handle: l.handle,
      accountId
    }
  }
  if (l.platform === 'bluesky' && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(user)) {
    return {
      origin: 'https://bsky.app',
      url: 'https://bsky.app/intent/compose',
      profile: '/profile/' + user,
      handle: l.handle,
      accountId
    }
  }
  const channel = channelFor(l.platform)
  if (channel) {
    requireThat(!channel.manual, 'unsupported')
    const raw = l.handle.replace(/^@/, '').trim()
    const weixinBiz = l.platform === 'weixin-official' && /^[a-zA-Z0-9_-]{3,118}={1,2}$/.test(raw)
    const allowSpaces = ['weixin-official', 'xiaohongshu', 'douyin'].includes(l.platform)
    const handle = weixinBiz ? raw : safeHandle(raw, allowSpaces)
    requireThat(!!handle && (weixinBiz || !handle.includes('=')))
    const segment =
      weixinBiz || /^[a-zA-Z0-9_.-]+$/.test(handle!) ? handle! : encodeURIComponent(handle!)
    return {
      origin: channel.origin,
      url: channel.compose,
      profile: channel.profile + segment,
      handle: l.handle,
      accountId,
      channel: l.platform
    }
  }
  const route = readRoutes[l.platform]
  if (route) {
    const handle = safeHandle(l.handle)
    requireThat(!!handle && !handle.includes('='))
    const segment = /^[a-zA-Z0-9_.-]+$/.test(handle!) ? handle! : encodeURIComponent(handle!)
    const origin = new URL(platforms.find((p) => p.id === l.platform)!.home).origin
    return {
      origin,
      url: origin + route.trend,
      profile: route.profile + segment,
      handle: l.handle,
      accountId,
      readOnly: l.platform
    }
  }
  throw new Issue('unsupported')
}
function watchSite(site: Site, kind: Watch['kind'], url: string) {
  if (kind === 'account') {
    const channel = site.channel ? channelFor(site.channel) : undefined
    const allowed = [channel?.feed, site.origin + site.profile].filter(Boolean) as string[]
    requireThat(allowed.includes(url), 'unsupported')
    return { ...site, url }
  }
  const trends = site.channel
    ? [channelFor(site.channel)!.trend]
    : site.readOnly
      ? [readRoutes[site.readOnly].trend]
      : site.profile.startsWith('/@')
        ? ['/explore', '/explore/tags']
        : ['/search', '/explore']
  requireThat(
    kind === 'post' ? postPath(site, url) : trends.some((path) => url === site.origin + path),
    'unsupported'
  )
  return { ...site, url }
}
function validate(c: Context, p: Plan) {
  const l = link(c, p.brand, p.account)
  requireThat(sum(l) === p.binding, 'stale')
  c.signal.throwIfAborted()
  return l
}
async function live(c: Context, p: Plan) {
  const l = validate(c, p)
  const e = await engine(c, p.brand, p.engine)
  requireThat(p.identity === sum(e.signature), 'stale')
  await checkWorkAccess(c, l)
  validate(c, p)
  return { e, l, site: c.ports.site(l) }
}
function message(
  l: Link,
  e: Engine,
  site: Site,
  description: string,
  purpose: 'publish' | 'draft' | 'watch' | 'sync' | 'start' | 'reply'
) {
  return {
    purpose,
    platform: l.platform,
    engine: e.destination,
    engineKey: e.key,
    target: [l.label, l.handle, l.instance].filter(Boolean).join(' · '),
    destination: site.url,
    description,
    summary: {
      targets: [
        {
          label: l.label || l.handle,
          platform: l.platform,
          ...(purpose === 'draft'
            ? { mode: 'draft' as const }
            : purpose === 'publish' || purpose === 'start'
              ? { mode: 'publish' as const }
              : {})
        }
      ],
      preview: description
    }
  }
}
async function track(c: Context, w: Watch) {
  try {
    const { e, l, site } = await live(c, w)
    const dest = {
      ...watchSite(site, w.kind, w.url),
      anchor: w.anchor || undefined,
      workflowId: w.workflow_id || undefined
    }
    const data = await c.ports.session(c.signal, l.instance, (run) =>
      monitor({ run, site: dest, decide: planner(e) }, w.kind)
    )
    validate(c, w)
    persist(c, w, data, l)
  } catch (err) {
    c.db
      .prepare('UPDATE watches SET error=?,interval=0,due=NULL WHERE id=?')
      .run(err instanceof Issue ? err.code : 'connection', w.id)
    throw err
  } finally {
    c.changed()
  }
}
function commentKey(row: { author: string; body: string; posted: string; remoteId?: string }) {
  if (row.remoteId) return 'id:' + row.remoteId
  return sum([row.author.trim().toLowerCase(), row.body.trim().replace(/\s+/g, ' ')])
}
function insertObservation(
  c: Context,
  w: Pick<Watch, 'id' | 'url' | 'engine'>,
  data: Observation,
  binding: Link,
  now: number
) {
  const sample = randomUUID()
  c.db
    .prepare("INSERT INTO samples VALUES(?,?,?,'dsphere-agent',?,?,?,?,?,?,?)")
    .run(
      sample,
      w.id,
      now,
      w.url,
      data.revision,
      binding.instance,
      w.engine,
      JSON.stringify({ ...data.metrics, _display: data.display }),
      JSON.stringify(data.items),
      Number(data.partial)
    )
  requireThat(
    c.db
      .prepare('UPDATE watch_days SET work_id=?,captured_comments=? WHERE sample=?')
      .run(binding.accountId, JSON.stringify(data.comments), sample).changes,
    'storage'
  )
  c.db.prepare('INSERT INTO sample_scope VALUES(?,?)').run(sample, sum(binding))
  for (const row of data.comments)
    c.db
      .prepare(
        `INSERT INTO comments(watch,key,author,body,posted,firstSeen,lastSeen,remote_id)
           VALUES(?,?,?,?,?,?,?,?)
           ON CONFLICT(watch,key) DO UPDATE SET author=excluded.author,body=excluded.body,posted=excluded.posted,lastSeen=excluded.lastSeen`
      )
      .run(w.id, commentKey(row), row.author, row.body, row.posted, now, now, row.remoteId ?? null)
}
function persist(c: Context, w: Watch, data: Observation, binding: Link) {
  const now = Date.now()
  transaction(c.db, () => {
    insertObservation(c, w, data, binding, now)
    // Auto-enroll valid discovered post URLs as manual post monitors when running account discovery.
    if (w.kind === 'account') {
      const l = link(c, w.brand, w.account)
      const site = c.ports.site(l)
      // A feed refresh must not overwrite a post's independently approved settings.
      const known = c.db.prepare(
        "SELECT 1 FROM watches WHERE brand=? AND account=? AND kind='post' AND url=?"
      )
      for (const item of data.items) {
        if (!item.url) continue
        const link = discoveryLink(site, item.url)
        if (link && !known.get(w.brand, w.account, link)) saveWatch(c, w, 'post', link, 0, null)
      }
    }
    c.db
      .prepare(
        'UPDATE watches SET error=NULL,due=CASE WHEN interval>0 THEN ?+interval*3600000 END WHERE id=?'
      )
      .run(now, w.id)
  })
}
function saveWatch(
  c: Context,
  p: Plan,
  kind: Watch['kind'],
  url: string,
  hours: number,
  limit: number | null,
  anchor: string | null = null,
  workflowId: string | null = null,
  metric: string | null = null
) {
  const existing = c.db
    .prepare('SELECT id FROM watches WHERE brand=? AND account=? AND kind=? AND url=?')
    .get(p.brand, p.account, kind, url)
  const id = String(existing?.id || randomUUID())
  c.db
    .prepare(
      `INSERT INTO watches(id,brand,kind,url,account,binding,engine,identity,interval,due,threshold,anchor,workflow_id,alert_metric)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET binding=excluded.binding,engine=excluded.engine,identity=excluded.identity,interval=excluded.interval,due=excluded.due,threshold=excluded.threshold,anchor=excluded.anchor,workflow_id=excluded.workflow_id,alert_metric=excluded.alert_metric,error=NULL`
    )
    .run(
      id,
      p.brand,
      kind,
      url,
      p.account,
      p.binding,
      p.engine,
      p.identity,
      hours,
      hours ? Date.now() + hours * 3600000 : null,
      limit,
      anchor,
      workflowId,
      metric
    )
  return id
}
function receipt(c: Context, j: Job, r: { url: string; revision: string; drafted?: boolean }) {
  transaction(c.db, () => {
    const nextState = r.drafted ? 'drafted' : 'verified'
    requireThat(
      c.db
        .prepare(
          "UPDATE deliveries SET state=?,reference=?,evidence=?,error=NULL WHERE id=? AND state='uncertain'"
        )
        .run(nextState, r.url, r.revision, j.id).changes,
      'stale'
    )
    if (!r.drafted) {
      const existing = c.db
        .prepare("SELECT id FROM watches WHERE brand=? AND account=? AND kind='post' AND url=?")
        .get(j.brand, j.account, r.url)
      const watchId = existing ? String(existing.id) : saveWatch(c, j, 'post', r.url, 0, null)
      c.db
        .prepare('INSERT INTO post_receipts VALUES(?,?,?,?) ON CONFLICT(watch,binding) DO NOTHING')
        .run(j.id, watchId, j.binding, Date.now())
      scheduleCheckpoints(c.db, j.brand, j.account)
    }
  })
}
function job(c: Context, brand: string, id: string) {
  const j = c.db.prepare('SELECT * FROM deliveries WHERE brand=? AND id=?').get(brand, id) as
    Job | undefined
  requireThat(j, 'forbidden')
  return j
}
function watch(c: Context, brand: string, id: string) {
  const w = c.db.prepare('SELECT * FROM watches WHERE brand=? AND id=?').get(brand, id) as
    Watch | undefined
  requireThat(w, 'forbidden')
  return w
}
async function deliver(c: Context, j: Job, skipStartPrompt = false) {
  const { db } = c
  const attempt = Date.now()
  requireThat(
    db
      .prepare(
        "UPDATE deliveries SET state='preparing',attempt=? WHERE id=? AND state='scheduled' AND due<=?"
      )
      .run(attempt, j.id, attempt).changes,
    'stale'
  )
  const steps: JobStep[] = []
  const recordStep = (next: JobStep) => {
    traceDeliveryStep(next.key, next.status)
    const idx = steps.findIndex((s) => s.key === next.key)
    if (idx >= 0) steps[idx] = next
    else steps.push(next)
    db.prepare('UPDATE deliveries SET progress=? WHERE id=?').run(JSON.stringify(steps), j.id)
    if (next.status === 'waiting-auth') {
      db.prepare(
        "UPDATE deliveries SET state='needs_user',error='needs-auth' WHERE id=? AND state='preparing'"
      ).run(j.id)
      c.queue.update(j.id, {
        stage: 'waiting-auth',
        step: next.label,
        detail: next.detail,
        url: next.detail,
        steps
      })
      c.changed()
    } else {
      if (next.key === 'auth-wait' && next.status === 'done') {
        db.prepare(
          "UPDATE deliveries SET state='preparing',error=NULL WHERE id=? AND state='needs_user'"
        ).run(j.id)
        c.changed()
      }
      c.queue.update(j.id, {
        stage: 'running',
        step: next.label,
        detail: next.detail,
        steps
      })
    }
  }
  let dir = ''
  const targetMode: 'publish' | 'draft' = j.mode === 'draft' ? 'draft' : 'publish'
  try {
    recordStep({
      key: 'prepare',
      label: 'Verify account, media & engine',
      status: 'running',
      at: Date.now()
    })
    requireThat(attempt - j.due < 1800000, 'stale')
    const { e, l, site } = await live(c, j)
    const draft = current(db, j.brand, j.doc, j.revision)
    const channel = channelFor(l.platform)
    const files = draft.attachments.map((id) =>
      String(db.prepare('SELECT mime FROM assets WHERE brand=? AND id=?').get(j.brand, id)?.mime)
    )
    if (channel) {
      const problem = channelProblem(channel, draft.body, draft.title, files)
      const allowAgentMedia =
        !!j.batch_id && files.length === 0 && problem !== 'title' && problem !== 'body'
      requireThat(!problem || allowAgentMedia)
    }
    recordStep({
      key: 'prepare',
      label: 'Account, media & engine verified',
      status: 'done',
      detail: site.url,
      at: Date.now()
    })
    const stage = async (run: Invoke) => {
      dir = await mkdtemp(join(tmpdir(), 'freesocial-send-'))
      const uploads: string[] = []
      for (const id of draft.attachments) {
        const file = db.prepare('SELECT name,bytes FROM assets WHERE brand=? AND id=?').get(j.brand, id)
        requireThat(file && file.bytes instanceof Uint8Array, 'storage')
        const path = join(dir, id + extname(String(file.name)))
        await writeFile(path, file.bytes, { mode: 0o600, flag: 'wx' })
        uploads.push(z.object({ uploadId: z.string() }).parse(await run('upload', { path })).uploadId)
      }
      return uploads
    }
    const result = await c.ports.session(c.signal, l.instance, (run) =>
      publish(
        { site, run, decide: planner(e), signal: c.signal, onProgress: recordStep },
        draft.body,
        async () => {
          if (!skipStartPrompt && j.due === j.created && targetMode === 'publish')
            requireThat(
              await c.ports.approve(
                message(l, e, site, (channel?.title ? draft.title + '\n' : '') + draft.body, 'start')
              ),
              'canceled'
            )
          await live(c, j)
          current(db, j.brand, j.doc, j.revision)
          validate(c, j)
          requireThat(
            db
              .prepare("UPDATE deliveries SET state='uncertain' WHERE id=? AND state='preparing'")
              .run(j.id).changes,
            'stale'
          )
          return j.id
        },
        draft.attachments.length ? () => stage(run) : undefined,
        files,
        channel?.title ? draft.title : undefined,
        targetMode
      )
    )
    receipt(c, j, result)
    recordStep({
      key: 'complete',
      label: result.drafted ? 'Saved as platform draft' : 'Published and verified',
      status: 'done',
      detail: result.url,
      at: Date.now()
    })
  } catch (e) {
    const code = e instanceof Issue ? e.code : 'connection'
    const nextState = code === 'needs-auth' ? 'needs_user' : 'blocked'
    const lastRunning = [...steps].reverse().find((s) => s.status === 'running')
    if (lastRunning && code !== 'needs-auth') {
      lastRunning.status = 'failed'
      lastRunning.detail = [lastRunning.detail, code].filter(Boolean).join(' · ')
      lastRunning.at = Date.now()
    } else if (!steps.length || (code !== 'needs-auth' && steps[steps.length - 1].status !== 'failed')) {
      steps.push({
        key: 'error',
        label:
          code === 'needs-auth' ? 'Waiting for sign-in in DSphere Browser' : 'Stopped before submission',
        status: code === 'needs-auth' ? 'waiting-auth' : 'failed',
        detail: code,
        at: Date.now()
      })
    }
    db.prepare(
      "UPDATE deliveries SET state=CASE WHEN state IN ('preparing','needs_user') THEN ? ELSE state END,error=?,progress=? WHERE id=?"
    ).run(nextState, code, JSON.stringify(steps), j.id)
    throw e
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true })
    c.changed()
  }
}
function summary(c: Context, brand: string) {
  const jobs = (
    c.db
      .prepare(
        `SELECT d.*, r.title AS docTitle, r.body AS docBody, r.attachments AS docAttachments,
                k.id AS campaignId, k.title AS campaignTitle
         FROM deliveries d
         LEFT JOIN revisions r ON r.brand=d.brand AND r.id=d.doc AND r.revision=d.revision
         LEFT JOIN campaign_variants v ON v.brand=d.brand AND v.id=d.doc
         LEFT JOIN campaigns k ON k.brand=v.brand AND k.id=v.campaign_id
         WHERE d.brand=? AND (d.state IN ('needs_user','uncertain','blocked') OR d.id IN (SELECT id FROM deliveries WHERE brand=d.brand ORDER BY created DESC LIMIT 100)) ORDER BY d.created DESC`
      )
      .all(brand) as Array<
      Job & {
        docTitle?: string | null
        docBody?: string | null
        docAttachments?: string | null
        campaignId?: string | null
        campaignTitle?: string | null
      }
    >
  ).map((row) => {
    let progress: JobStep[] = []
    if (row.progress) {
      try {
        const parsed = JSON.parse(row.progress)
        if (Array.isArray(parsed)) progress = parsed as JobStep[]
      } catch {
        progress = []
      }
    }
    let attachmentCount = 0
    if (row.docAttachments) {
      try {
        const arr = JSON.parse(row.docAttachments)
        if (Array.isArray(arr)) attachmentCount = arr.length
      } catch {
        attachmentCount = 0
      }
    }
    return {
      ...row,
      progress,
      docTitle: row.docTitle ?? '',
      docBody: row.docBody ? row.docBody.slice(0, 600) : '',
      attachmentCount
    }
  })
  const watches = (
    c.db.prepare('SELECT * FROM watches WHERE brand=? ORDER BY rowid DESC').all(brand) as Watch[]
  ).map((w) => {
    const history = c.db
      .prepare(
        'SELECT id,at,revision,partial,metrics,items FROM samples WHERE watch=? ORDER BY at DESC LIMIT 30'
      )
      .all(w.id)
      .map((r) => {
        const { _display: display, ...metrics } = JSON.parse(String(r.metrics))
        return {
          at: Number(r.at),
          revision: String(r.revision),
          partial: !!r.partial,
          metrics: metrics as Observation['metrics'],
          display: display as Observation['display'],
          items: JSON.parse(String(r.items)) as Observation['items']
        }
      })
    const comments = c.db
      .prepare(
        `SELECT key,author,body,posted,seen,firstSeen,lastSeen FROM comments c WHERE watch=? AND (seen=0 OR key IN (SELECT key FROM comments WHERE watch=c.watch ORDER BY firstSeen DESC LIMIT 100)) ORDER BY firstSeen DESC`
      )
      .all(w.id) as Array<{
      key: string
      author: string
      body: string
      posted: string
      seen: number
      firstSeen: number
      lastSeen: number | null
    }>
    return { ...w, history, comments }
  })
  return { jobs, watches }
}
function enqueue<T>(c: Context, meta: QueueMeta, fn: (c: Context) => Promise<T>) {
  return c.queue.enqueue(meta, c.signal, (signal) => {
    const scoped = Object.create(c) as Context
    Object.defineProperty(scoped, 'signal', { value: signal })
    return fn(scoped)
  })
}
function validatePayloadForAccount(
  c: Context,
  brand: string,
  platform: string,
  title: string,
  body: string,
  attachments: string[]
) {
  requireThat(body.trim())
  const channel = channelFor(platform)
  if (channel) {
    const files = attachments.map((assetId) =>
      String(c.db.prepare('SELECT mime FROM assets WHERE brand=? AND id=?').get(brand, assetId)?.mime)
    )
    requireThat(!channelProblem(channel, body, title, files))
  } else {
    requireThat(
      Array.from(body).length <= (platform === 'bluesky' ? 300 : 500) && attachments.length <= 4
    )
  }
}
type DeliveryRequest = {
  account: string
  engine: string
  instance: string
  mode: 'publish' | 'draft'
  due: number | null
  title: string
  body: string
  attachments: string[]
}
export type PreparedDelivery = DeliveryRequest & { l: Link; site: Site; e: Engine }

function assertDeliverable(c: Context, brand: string, l: Link, r: DeliveryRequest) {
  const channel = channelFor(l.platform)
  requireThat(r.body.trim())
  if (r.mode === 'draft') requireThat(channel?.draft, 'unsupported')
  validatePayloadForAccount(c, brand, l.platform, r.title, r.body, r.attachments)
  assertCompliant(c.db, brand, l.platform, channel?.title ? r.title : '', r.body)
}

// Shared by every operation that approves one exact revision.
export async function prepareDelivery(
  c: Context,
  brand: string,
  r: DeliveryRequest
): Promise<PreparedDelivery> {
  const l = link(c, brand, r.account)
  const site = c.ports.site(l)
  requireThat(!site.readOnly, 'unsupported')
  requireThat(r.instance === l.instance)
  assertDeliverable(c, brand, l, r)
  const e = await engine(c, brand, r.engine)
  return {
    account: r.account,
    engine: r.engine,
    instance: r.instance,
    mode: r.mode,
    due: r.due,
    title: r.title,
    body: r.body,
    attachments: r.attachments,
    l,
    site,
    e
  }
}

export function reviewTarget(c: Context, brand: string, p: PreparedDelivery): ApprovalTarget {
  const channel = channelFor(p.l.platform)
  const profile = c.db
    .prepare('SELECT model,provider FROM profiles WHERE brand=? AND id=?')
    .get(brand, p.engine)
  return {
    label: p.l.label || p.l.handle,
    platform: p.l.platform,
    mode: p.mode,
    schedule: p.due ? new Date(p.due).toLocaleString(c.locale) : c.locale === 'en' ? 'Now' : '立即',
    review: {
      content: channel?.title ? p.title + '\n\n' + p.body : p.body,
      media: p.attachments.map((asset) =>
        String(c.db.prepare('SELECT name FROM assets WHERE brand=? AND id=?').get(brand, asset)?.name)
      ),
      engine: p.e.destination,
      engineKey: p.e.key,
      ...(profile
        ? { model: { model: String(profile.model), provider: String(profile.provider) } }
        : {}),
      instance: p.l.instance
    }
  }
}

// Rechecks everything that may have changed while the operator was confirming.
export function recordDelivery(
  c: Context,
  brand: string,
  p: PreparedDelivery,
  doc: string,
  revision: number,
  created: number
) {
  requireThat(sum(link(c, brand, p.account)) === sum(p.l), 'stale')
  assertDeliverable(c, brand, p.l, p)
  c.signal.throwIfAborted()
  const deliveryId = randomUUID()
  requireThat(
    c.db
      .prepare(
        `INSERT OR IGNORE INTO deliveries(id,brand,doc,revision,account,binding,engine,identity,instance,due,state,created,mode) VALUES(?,?,?,?,?,?,?,?,?,?,'scheduled',?,?)`
      )
      .run(
        deliveryId,
        brand,
        doc,
        revision,
        p.account,
        sum(p.l),
        p.engine,
        sum(p.e.signature),
        p.l.instance,
        p.due ?? created,
        created,
        p.mode
      ).changes,
    'duplicate'
  )
  return deliveryId
}

export async function runDelivery(c: Context, brand: string, id: string, reviewed: boolean) {
  const j = job(c, brand, id)
  try {
    await enqueue(
      c,
      {
        id,
        brand,
        kind: j.mode === 'draft' ? 'draft' : 'publish',
        account: j.account,
        instance: j.instance
      },
      (scoped) => deliver(scoped, job(scoped, brand, id), reviewed)
    )
  } catch (err) {
    if (!reviewed) throw err
    // A job stopped while waiting in the queue must not be picked up later by the scheduler.
    const code = err instanceof Issue ? err.code : 'connection'
    c.db
      .prepare(
        "UPDATE deliveries SET state='blocked',error=? WHERE brand=? AND id=? AND state='scheduled'"
      )
      .run(code, brand, id)
    c.changed()
    return { id, account: j.account, state: job(c, brand, id).state, error: code as string }
  }
  return { id, account: j.account, state: job(c, brand, id).state }
}

async function adaptSessionForPlatform(
  e: Engine,
  detail: ContentSessionDetail,
  platform: string
): Promise<{ title: string; body: string }> {
  const ch = channelFor(platform)
  const titleLimit = ch?.title || 0
  const bodyLimit = ch?.limit || (platform === 'bluesky' ? 300 : 500)
  const fallbackTitle = detail.session.title.slice(0, titleLimit || 240)
  const fullTranscript = await buildSessionPublishTranscript(detail)
  const cleanedFallbackBody = (detail.latestMarkdown || fullTranscript)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/!\[\[[^\]]*\]\]/g, '')
    .trim()
    .slice(0, bodyLimit)
  try {
    const prompt = [
      `Prepare a finished social post for publishing on ${platform} based on the full content creation chat session below.`,
      'Follow the user goals, revisions, attached files, tone, and final agreed version from the conversation history. Remove meta-discussion and chat wrappers.',
      titleLimit
        ? `Return a JSON object {"title":"<= ${titleLimit} chars","body":"<= ${bodyLimit} chars"} with no extra prose.`
        : `Return a JSON object {"title":"","body":"<= ${bodyLimit} chars"} with no extra prose.`,
      '',
      fullTranscript.slice(0, 48000)
    ].join('\n')
    const raw = await e.ask(prompt)
    const match = raw.match(/\{[\s\S]*\}/)
    if (match) {
      const parsed = z
        .object({ title: z.string().optional(), body: z.string().min(1) })
        .safeParse(JSON.parse(match[0]))
      if (parsed.success) {
        const adaptedTitle = (parsed.data.title || fallbackTitle).trim().slice(0, titleLimit || 240)
        const adaptedBody = parsed.data.body.trim().slice(0, bodyLimit)
        if (adaptedBody) return { title: adaptedTitle, body: adaptedBody }
      }
    }
  } catch {
    // Fall back to latest session markdown if agent adaptation is unavailable.
  }
  return {
    title: fallbackTitle,
    body: cleanedFallbackBody || detail.session.title.slice(0, bodyLimit)
  }
}

const boundAccount = z.strictObject({
  ...key,
  instance: z.string().min(1).max(180),
  workId: z.string().min(1).max(180).nullable()
})
function withAccount<T>(
  c: Context,
  a: z.infer<typeof boundAccount>,
  kind: 'open' | 'discover' | 'sync',
  center: boolean,
  action: (ctx: Context, l: Link, recheck: () => void, address: string | undefined) => Promise<T>,
  jobId: string = randomUUID()
) {
  const selected = link(c, a.brand, a.id)
  requireThat(selected.instance === a.instance && (selected.accountId || null) === a.workId, 'stale')
  const binding = sum(selected)
  const resolve = () => (center ? centerAddress(c, a.brand, a.id, selected.platform) : undefined)
  const address = resolve()
  return enqueue(
    c,
    { id: jobId, brand: a.brand, account: a.id, instance: a.instance, kind },
    async (ctx) => {
      const recheck = () => {
        ctx.signal.throwIfAborted()
        requireThat(sum(link(ctx, a.brand, a.id)) === binding && resolve() === address, 'stale')
      }
      recheck()
      return action(ctx, selected, recheck, address)
    }
  )
}
function syncProgress<K extends string>(
  ctx: Context,
  jobId: string,
  labels: Record<K, Record<Locale, string>>
) {
  const steps: JobStep[] = []
  return (key: K, detail?: string) => {
    const label = labels[key][ctx.locale]
    const previous = steps.at(-1)
    if (previous?.key === key) previous.detail = detail
    else {
      if (previous) previous.status = 'done'
      steps.push({ key, label, at: Date.now(), status: 'running', detail })
    }
    ctx.queue.update(jobId, { step: label, steps })
  }
}

function syncPreview(
  ctx: Context,
  a: { brand: string; id: string; requestId: string },
  jobId: string
): ReportPreview | undefined {
  const send = ctx.ports.accountSyncPreview
  if (!send) return
  return (progress) => {
    if (ctx.active === a.brand && !ctx.signal.aborted)
      send({
        type: 'account-sync-preview',
        brand: a.brand,
        account: a.id,
        jobId,
        requestId: a.requestId,
        progress
      })
  }
}

const syncInput = boundAccount.extend({ requestId: id, profile: z.boolean() })
function syncAccount(
  c: Context,
  a: z.infer<typeof syncInput>,
  schedule?: Schedule,
  grant?: { ensure: () => void; reference: string }
) {
  const jobId = schedule ? 'account-auto:' + schedule.revision : syncJobId(a.requestId)
  requireThat(!c.queue.list().some((job) => job.id === jobId), 'stale')
  return withAccount(
    c,
    a,
    'sync',
    a.profile || !!schedule,
    async (ctx, l, checkBinding, address) => {
      function recheck() {
        checkBinding()
        grant?.ensure()
        if (schedule) {
          assertCurrent(ctx, schedule)
          requireThat(address === schedule.url, 'stale')
        }
      }
      recheck()
      const report = syncProgress(ctx, jobId, syncSteps)
      if (a.profile) requireThat(address && address === centerPreset(l.platform), 'stale')
      async function verify(): Promise<SessionStatus> {
        recheck()
        report('session')
        const checks = await refreshSessions(ctx, a.brand, { id: a.id }).catch((e) => {
          if (!a.profile) throw e
          return null
        })
        recheck()
        return checks?.get(a.id)?.status ?? 'unchecked'
      }
      if (!a.profile || !address) return { sample: null, session: await verify() }
      return captureProfile(ctx, a.brand, a.id, l, recheck, address, {
        report,
        verify,
        authorizeScheduled: grant
          ? (details, observed, status) =>
              verifyReference(
                ctx,
                { brand: a.brand, id: a.id, reference: grant.reference },
                details,
                observed,
                status
              )
          : schedule
            ? (details, observed, status) =>
                verifyScheduledProfile(ctx, schedule, details, observed, status)
            : undefined,
        preview: schedule ? undefined : syncPreview(ctx, a, jobId)
      })
    },
    jobId
  )
}
// Store each page as it finishes, without resetting independent watch settings.
function saveSyncPage(
  ctx: Context,
  plan: Plan,
  l: Link,
  kind: 'account' | 'post',
  url: string,
  data: Observation
) {
  validate(ctx, plan)
  transaction(ctx.db, () => {
    const existing = ctx.db
      .prepare('SELECT id FROM watches WHERE brand=? AND account=? AND kind=? AND url=?')
      .get(plan.brand, plan.account, kind, url)
    const id = existing ? String(existing.id) : saveWatch(ctx, plan, kind, url, 0, null)
    insertObservation(ctx, { id, url, engine: plan.engine }, data, l, Date.now())
  })
}

const postSyncInput = boundAccount.extend({ requestId: id, engine: engineId, postUrl: url.optional() })
function syncPosts(
  c: Context,
  a: z.infer<typeof postSyncInput>,
  grant?: { ensure: () => void; identity: string }
) {
  const jobId = postSyncJobId(a.requestId)
  requireThat(
    !c.queue
      .list()
      .some((job) => job.id === jobId || (job.account === a.id && job.id.startsWith('posts-sync:'))),
    'duplicate'
  )
  return withAccount(
    c,
    a,
    'sync',
    false,
    async (ctx, l, checkBinding) => {
      const localDouyin = l.platform === 'douyin' && !l.accountId
      const confirmed = localDouyin ? readProfile(ctx, a.brand, a.id) : null
      const recheck = () => {
        checkBinding()
        grant?.ensure()
        if (localDouyin)
          requireThat(readProfile(ctx, a.brand, a.id)?.sample === confirmed?.sample, 'stale')
      }
      const report = syncProgress(ctx, jobId, postSyncSteps)
      report('approve')
      const site = ctx.ports.site(l)
      const feed = (site.channel && channelFor(site.channel)?.feed) || site.origin + site.profile
      const single = a.postUrl
      let listingFirst = false
      if (single) {
        const saved = publishedPosts(
          ctx,
          a.brand,
          (account) => {
            const binding = link(ctx, a.brand, account)
            return { site: ctx.ports.site(binding), binding: sum(binding) }
          },
          a.id
        )
        const previous = saved.find((p) => p.url === single)
        requireThat(previous, 'denied')
        listingFirst = site.channel === 'weixin-official' && previous.listingLikes !== null
      }
      const dest = single ? watchSite(site, 'post', single) : watchSite(site, 'account', feed)
      const e = await engine(ctx, a.brand, a.engine)
      const plan = {
        id: a.requestId,
        brand: a.brand,
        account: a.id,
        engine: a.engine,
        binding: sum(l),
        identity: sum(e.signature)
      }
      recheck()
      const description = single
        ? site.channel === 'weixin-official'
          ? ctx.locale === 'en'
            ? 'Check this article’s likes in the account list and read available engagement and up to 20 visible comments in DSphere Browser.'
            : '在 DSphere 浏览器中核对本账号近期作品列表中的本文点赞数，并读取文章互动数据及最多 20 条可见留言。'
          : ctx.locale === 'en'
            ? 'Read engagement and up to 20 visible comments for this post in DSphere Browser.'
            : '通过 DSphere 浏览器读取此作品的互动数据和最多 20 条可见评论。'
        : ctx.locale === 'en'
          ? 'Read up to 20 recent posts in DSphere Browser, then open each post to read engagement and up to 20 visible comments. Save daily readings locally.'
          : '通过 DSphere 浏览器读取最多 20 条近期作品，逐条打开并读取互动数据和最多 20 条可见评论，按日保存到本机。'
      const verification = confirmed
        ? ctx.locale === 'en'
          ? 'Check the signed-in Douyin ID on the self profile before reading published videos. '
          : '从个人主页核对当前登录的抖音号，再读取已发布作品。'
        : ''
      const destination = confirmed && !single ? { ...dest, url: centerPreset('douyin') } : dest
      if (grant) {
        grant.ensure()
        requireThat(grant.identity === checkpointIdentity(ctx, a.brand, e), 'stale')
      } else
        requireThat(
          await ctx.ports.approve(message(l, e, destination, verification + description, 'sync')),
          'canceled'
        )
      recheck()
      report('account')
      const { e: approved } = await live(ctx, plan)
      const preview = syncPreview(ctx, a, jobId)
      let douyinListing: Observation | undefined
      const verifyLocal = async (interrupted?: Issue) => {
        if (l.accountId) return
        const checks = await refreshSessions(ctx, a.brand, { id: a.id })
        const status = checks.get(a.id)?.status
        requireThat(status !== 'offline', 'connection')
        requireThat(status !== 'signed-out', 'needs-auth')
        const locals = listAccounts(ctx.db, a.brand).filter(
          (row) => !row.workId && row.instance === l.instance && row.platform === l.platform
        )
        if (localDouyin && status === 'mismatch') throw new Issue('douyin-account-mismatch')
        if (localDouyin && status === 'browser-signed-in' && locals.length > 1)
          requireThat(confirmed, 'douyin-profile-required')
        if (confirmed && (status === 'signed-in' || status === 'browser-signed-in')) {
          // Never start another browser task while a previous open is uncertain.
          if (interrupted?.code === 'page-open-unknown') throw interrupted
          recheck()
          if (!interrupted)
            report(
              'account',
              ctx.locale === 'en' ? 'Checking the signed-in Douyin ID…' : '正在核对当前登录的抖音号…'
            )
          const list = !single && !interrupted
          if (list) {
            await planner(approved)(
              'Verify the Douyin self profile, then read up to 20 published video links, titles and play counts from that profile.',
              ['collect'],
              { url: centerPreset('douyin'), account: l.label }
            )
            recheck()
          }
          const listing = await verifyDouyinSelf(
            ctx,
            l,
            recheck,
            confirmed.details.publicId,
            preview,
            list
          )
          if (list) douyinListing = listing
          preview?.({ stage: 'preview' })
          return
        }
        requireThat(
          status === 'signed-in' || (status === 'browser-signed-in' && locals.length === 1),
          'denied'
        )
      }
      await verifyLocal()
      recheck()
      let engineStopped = false
      function read(target: Site, kind: 'account' | 'post', selected: Engine, position = '') {
        const decide = planner(selected)
        return ctx.ports.session(ctx.signal, l.instance, (run) =>
          monitor(
            {
              run: withPostOpenRecovery(
                run,
                async (error) => {
                  report(
                    kind === 'account' && !single ? 'open' : 'details',
                    ctx.locale === 'en'
                      ? 'Reconnecting to DSphere Browser…'
                      : '正在重新连接 DSphere 浏览器…'
                  )
                  await waitForBoundBrowser(ctx, l.instance, error)
                  recheck()
                  await live(ctx, plan)
                  await verifyLocal(error)
                },
                recheck
              ),
              site: target,
              decide: async (...args) => {
                recheck()
                try {
                  const choice = await decide(...args)
                  recheck()
                  return choice
                } catch (error) {
                  engineStopped = true
                  throw error
                }
              },
              signal: ctx.signal,
              startPreview: preview
                ? (tab, allowed) => startSyncPreview(ctx, l, recheck, preview, tab, run, allowed)
                : undefined
            },
            kind,
            kind === 'account'
              ? single
                ? undefined
                : report
              : (step) => {
                  const action =
                    step === 'locate'
                      ? ctx.locale === 'en'
                        ? 'Metrics'
                        : '互动数据'
                      : ctx.locale === 'en'
                        ? 'Comments'
                        : '评论'
                  report('details', position + ' · ' + action)
                }
          )
        )
      }
      async function refreshListing(url: string, selected: Engine) {
        report('details', ctx.locale === 'en' ? 'Checking account listing…' : '正在核对账号作品列表…')
        preview?.({ stage: 'preview' })
        let data: Observation
        try {
          data = await read(watchSite(site, 'account', feed), 'account', selected)
        } catch (error) {
          if (error instanceof Issue && error.code === 'page-open-unknown')
            throw new Issue('listing-open-unknown')
          throw error
        }
        recheck()
        const item = listingReading(site, data.items, url)
        if (!item) return
        saveSyncPage(ctx, plan, l, 'account', feed, { ...data, items: [item], partial: true })
        return item.volume.trim()
      }
      const links = new Set<string>()
      let partial = false
      if (single) links.add(single)
      else {
        report('open')
        const data = douyinListing ?? (await read(dest, 'account', approved))
        if (douyinListing) {
          report('locate')
          report('collect')
        }
        recheck()
        report('validate')
        requireThat(data.items.length <= 20, 'size')
        const items = data.items.flatMap((item) => {
          const url = item.url && discoveryLink(site, item.url)
          if (!url || links.has(url)) return []
          links.add(url)
          return [{ ...item, topic: item.topic === item.url ? url : item.topic, url }]
        })
        requireThat(items.length, 'unsupported')
        partial = data.partial || items.length !== data.items.length
        saveSyncPage(ctx, plan, l, 'account', douyinListing ? centerPreset('douyin') : feed, {
          ...data,
          items,
          partial
        })
      }

      let readings = 0,
        comments = 0,
        limited = 0,
        index = 0
      const unavailable: string[] = []
      try {
        for (const url of links) {
          recheck()
          let listingLikes: string | undefined
          if (listingFirst) {
            try {
              listingLikes = await refreshListing(url, approved)
            } catch (error) {
              // A missing row does not rule out directly measurable article data.
              if (engineStopped || !(error instanceof Issue) || error.code !== 'unsupported') throw error
            }
            recheck()
            await verifyLocal()
          }
          const position = ++index + ' / ' + links.size
          report('details', position + (ctx.locale === 'en' ? ' · Opening' : ' · 正在打开'))
          preview?.({ stage: 'preview' })
          const current = single && !listingFirst ? approved : (await live(ctx, plan)).e
          const target = watchSite(site, 'post', url)
          let sample: Observation
          try {
            sample = await read({ ...target, listingAuthor: l.label }, 'post', current, position)
          } catch (error) {
            recheck()
            if (
              single &&
              !engineStopped &&
              site.channel === 'weixin-official' &&
              error instanceof Issue &&
              (error.code === 'post-metrics-unavailable' ||
                (listingLikes &&
                  [
                    'page-open-unknown',
                    'browser-disconnected',
                    'connection',
                    'timeout',
                    'page-open-failed',
                    'unsupported'
                  ].includes(error.code)))
            ) {
              if (!listingFirst) {
                const { e } = await live(ctx, plan)
                await verifyLocal()
                listingLikes = await refreshListing(url, e)
              }
              requireThat(listingLikes, 'post-metrics-unavailable')
              report('save')
              return {
                synced: 1,
                readings: 0,
                comments: 0,
                limited: 0,
                unavailable: [],
                partial: true,
                listingLikes,
                articleError: error.code
              }
            }
            // A missing or inaccessible post does not invalidate other verified pages.
            if (
              single ||
              engineStopped ||
              !(error instanceof Issue) ||
              ![
                'unsupported',
                'connection',
                'denied',
                'page-open-failed',
                'post-metrics-unavailable'
              ].includes(error.code)
            )
              throw error
            preview?.({ stage: 'preview-unavailable' })
            unavailable.push(url)
            continue
          }
          recheck()
          if (index === links.size) report('save')
          saveSyncPage(ctx, plan, l, 'post', url, sample)
          readings++
          comments += sample.comments.length
          if (sample.partial) limited++
        }
        return {
          synced: links.size,
          readings,
          comments,
          limited,
          unavailable,
          partial: partial || limited > 0 || unavailable.length > 0
        }
      } finally {
        // Refresh the local list even when a later page was canceled.
        ctx.changed()
      }
    },
    jobId
  )
}

const replyInput = z.strictObject({
  requestId: id.optional(),
  ...key,
  commentKey: z.string().min(1),
  target: boundAccount
    .omit({ brand: true })
    .extend({ postUrl: url, author: z.string().min(1), body: z.string().min(1) }),
  engine: engineId
})

function withReply<T>(
  c: Context,
  a: z.infer<typeof replyInput>,
  drafting: boolean,
  execute: (ctx: Context, report: ReportReply, preview?: ReportPreview) => Promise<T>
) {
  const requestId = a.requestId ?? randomUUID()
  const jobId = replyJobId(requestId)
  requireThat(!c.queue.list().some((job) => job.id === jobId), 'stale')
  const { id: account, instance } = a.target
  requireThat(link(c, a.brand, account).instance === instance, 'stale')
  // Text generation serializes on its engine, independently of browser work.
  const lane = drafting ? replyDraftLane(a.engine) : instance
  return enqueue(
    c,
    { id: jobId, brand: a.brand, kind: 'reply', account, instance: lane },
    async (ctx) => {
      const report = syncProgress(ctx, jobId, replySteps)
      report('context')
      return execute(
        ctx,
        report,
        !drafting && a.requestId
          ? syncPreview(ctx, { brand: a.brand, id: account, requestId }, jobId)
          : undefined
      )
    }
  )
}

function replyContext(c: Context, a: z.infer<typeof replyInput>) {
  const w = watch(c, a.brand, a.id)
  const target = a.target
  requireThat(w.kind === 'post' && w.url === target.postUrl && w.account === target.id, 'stale')
  const l = link(c, a.brand, w.account)
  requireThat(l.instance === target.instance && (l.accountId || null) === target.workId, 'stale')
  const site = { ...c.ports.site(l), url: w.url }
  requireThat(!site.readOnly && postPath(site, w.url), 'unsupported')
  const saved = savedPostComments(c, { ...target, brand: a.brand }, commentKey).find(
    (row) => row.watch === w.id && row.key === a.commentKey
  )
  requireThat(saved && saved.author === target.author && saved.body === target.body, 'stale')
  const current = c.db.prepare(
    'SELECT remote_id FROM comments WHERE watch=? AND key=? AND author=? AND body=?'
  )
  const selected = () => current.get(w.id, a.commentKey, target.author, target.body)
  const comment = selected()
  requireThat(comment, 'stale')
  return { w, target, l, site, selected, comment }
}

function checkpointIdentity(c: Context, brand: string, e: Engine) {
  return sum([
    e.signature,
    c.db.prepare('SELECT revision FROM profiles WHERE brand=? AND id=?').get(brand, e.key)?.revision ??
      null
  ])
}
async function runCheckpoint(c: Context, item: NonNullable<ReturnType<typeof dueCheckpoint>>) {
  const { brand, account, instance } = item
  return enqueue(
    c,
    { brand, account, instance, id: 'checkpoint:' + item.delivery + ':' + item.hours, kind: 'watch' },
    (ctx) =>
      claimRead(ctx, item, async (check) => {
        const ensure = () => {
          check()
          const l = link(ctx, brand, account)
          requireThat(sum(l) === item.binding && l.instance === instance, 'stale')
          return l
        }
        const l = ensure()
        const e = await engine(ctx, brand, item.engine)
        requireThat(checkpointIdentity(ctx, brand, e) === item.identity, 'stale')
        const dest = watchSite(ctx.ports.site(l), 'post', item.url)
        requireThat(!dest.readOnly, 'unsupported')
        await checkWorkAccess(ctx, l)
        ensure()
        if (!l.accountId) {
          const status = (await refreshSessions(ctx, brand, { id: account })).get(account)?.status
          requireThat(status !== 'offline', 'connection')
          requireThat(status !== 'signed-out', 'needs-auth')
          const profile = l.platform === 'douyin' ? readProfile(ctx, brand, account) : null
          requireThat(status === 'signed-in' || (profile && status === 'browser-signed-in'), 'denied')
          if (profile)
            await verifyDouyinSelf(
              ctx,
              l,
              () => {
                ensure()
                requireThat(readProfile(ctx, brand, account)?.sample === profile.sample, 'stale')
              },
              profile.details.publicId,
              undefined,
              false
            )
        }
        ensure()
        const decide = planner(e)
        const data = await ctx.ports.session(ctx.signal, instance, (run) =>
          monitor(
            {
              site: dest,
              signal: ctx.signal,
              run: async (...args) => {
                ensure()
                return run(...args)
              },
              decide: async (...args) => {
                ensure()
                return decide(...args)
              }
            },
            'post'
          )
        )
        const current = await engine(ctx, brand, item.engine)
        requireThat(checkpointIdentity(ctx, brand, current) === item.identity, 'stale')
        return (now) => {
          ensure()
          insertObservation(ctx, { id: item.watch, url: item.url, engine: item.engine }, data, l, now)
        }
      })
  )
}

const briefing = briefingFeature({
  async approve(c, brand, ids, key, profiles, time, zone) {
    const e = await engine(c, brand, key)
    const identity = checkpointIdentity(c, brand, e)
    const targets = ids.map((id) => {
      const l = link(c, brand, id)
      requireThat(!c.ports.site(l).readOnly, 'unsupported')
      const profile = profiles ? readProfile(c, brand, id) : null
      requireThat(!profiles || profile, 'stale')
      return { id, binding: sum(l), reference: profile?.sample ?? null }
    })
    for (const item of targets) {
      const l = link(c, brand, item.id)
      requireThat(item.binding === sum(l), 'stale')
      const note =
        c.locale === 'en'
          ? (time ? 'Daily at ' + time + ' ' + zone : 'One briefing') +
            ' including manual resume. ' +
            (profiles ? 'Refresh the confirmed profile. ' : '') +
            'Read up to 20 posts with engagement and visible comments. Engine fees may apply. No publishing or replies.'
          : (time ? '每天 ' + time + ' ' + zone : '单次简报') +
            '（含手动续跑）。' +
            (profiles ? '同步已确认的主页。' : '') +
            '读取最多 20 条作品的互动和可见评论。引擎可能产生费用。不会发布或回复。'
      requireThat(await c.ports.approve(message(l, e, c.ports.site(l), note, 'sync')), 'canceled')
    }
    requireThat(identity === checkpointIdentity(c, brand, await engine(c, brand, key)), 'stale')
    return { identity, targets }
  },
  async read(c, plan, item, step, check, run) {
    const { brand } = plan
    const id = item.id
    const l = link(c, brand, id)
    const ensure = () => {
      check()
      requireThat(sum(link(c, brand, id)) === item.binding, 'stale')
    }
    ensure()
    const request = { brand, id, instance: l.instance, workId: l.accountId || null, requestId: run }
    const e = await engine(c, brand, plan.engine)
    requireThat(checkpointIdentity(c, brand, e) === plan.identity, 'stale')
    if (step === 'profile') {
      requireThat(item.reference, 'stale')
      const result = await syncAccount(c, { ...request, profile: true }, undefined, {
        ensure,
        reference: item.reference
      })
      requireThat(result.sample, 'stale')
      return { readings: 1, partial: false }
    }
    const result = await syncPosts(
      c,
      { ...request, engine: plan.engine },
      { ensure, identity: plan.identity }
    )
    return { readings: result.readings, partial: result.partial }
  }
})

export const social = {
  ...briefing.ops,
  'checkpoints.list': operation(
    z.strictObject(scope),
    (c, { brand }) =>
      c.db
        .prepare(
          `SELECT g.account,g.engine,g.paused,
   (SELECT count(*) FROM checkpoints p JOIN deliveries d ON d.id=p.delivery WHERE d.brand=g.brand AND d.account=g.account AND d.binding=g.binding AND p.state IN ('pending','reading')) AS remaining
   FROM read_grants g WHERE g.brand=?`
        )
        .all(brand) as { account: string; engine: string; paused: string | null; remaining: number }[]
  ),
  'checkpoints.disable': operation(z.strictObject(key), (c, a) => {
    transaction(c.db, () => revokeReads(c, a.brand, a.id))
    c.changed()
    return true
  }),
  'checkpoints.enable': operation(
    boundAccount.extend({ engine: engineId, permitted: z.literal(true) }),
    async (c, a) => {
      const l = link(c, a.brand, a.id)
      requireThat(l.instance === a.instance && (l.accountId || null) === a.workId, 'stale')
      const site = c.ports.site(l)
      requireThat(!site.readOnly, 'unsupported')
      const e = await engine(c, a.brand, a.engine)
      const identity = checkpointIdentity(c, a.brand, e)
      const note =
        c.locale === 'en'
          ? 'Read engagement and visible comments on verified posts at +2h, +24h, +72h and +7d. Includes future verified posts until disabled. Each read can call the selected engine. Fees may apply.'
          : '在核实发布后 2 小时、24 小时、72 小时、7 天读取作品互动与公开评论。停用前包括后续核实的作品。每次读取会调用所选引擎，可能产生费用。'
      requireThat(await c.ports.approve(message(l, e, site, note, 'watch')), 'canceled')
      requireThat(
        identity === checkpointIdentity(c, a.brand, await engine(c, a.brand, a.engine)),
        'stale'
      )
      const binding = sum(l)
      requireThat(sum(link(c, a.brand, a.id)) === binding, 'stale')
      c.signal.throwIfAborted()
      transaction(c.db, () => {
        revokeReads(c, a.brand, a.id)
        c.db
          .prepare(
            'INSERT INTO read_grants(brand,account,binding,instance,engine,identity,grant_id) VALUES(?,?,?,?,?,?,?)'
          )
          .run(a.brand, a.id, binding, l.instance, a.engine, identity, randomUUID())
        c.db
          .prepare(
            `UPDATE checkpoints SET state='pending',error=NULL,attempts=0 WHERE state='paused' AND expires>? AND delivery IN (SELECT id FROM deliveries WHERE brand=? AND account=? AND binding=?)`
          )
          .run(Date.now(), a.brand, a.id, binding)
        scheduleCheckpoints(c.db, a.brand, a.id)
      })
      c.changed()
      return true
    }
  ),

  'posts.sync': operation(postSyncInput, syncPosts, { timeoutMs: 30 * 60_000 }),
  'social.postComments': operation(boundAccount.extend({ postUrl: url }), (c, a) => {
    const selected = link(c, a.brand, a.id)
    requireThat(selected.instance === a.instance && (selected.accountId || null) === a.workId, 'stale')
    requireThat(discoveryLink(c.ports.site(selected), a.postUrl) === a.postUrl, 'invalid')
    return savedPostComments(c, a, commentKey)
  }),
  'social.posts': operation(z.strictObject(scope), (c, a) =>
    publishedPosts(c, a.brand, (account) => {
      const l = link(c, a.brand, account)
      return { site: c.ports.site(l), binding: sum(l) }
    })
  ),
  'social.dashboard': operation(z.strictObject(scope), (c, a) => ({
    profiles: savedProfiles(c, a.brand),
    ...summary(c, a.brand)
  })),
  'social.list': operation(z.strictObject(scope), (c, a) => summary(c, a.brand)),
  'social.scheduleAll': operation(z.strictObject({}), (c) => {
    const deliveries = c.db
      .prepare(
        `SELECT d.id,d.brand,b.name brandName,d.account,a.platform,a.label accountLabel,a.handle,d.engine,d.due,d.state,d.mode,d.batch_id,r.title
         FROM deliveries d
         JOIN brands b ON b.id=d.brand
         JOIN accounts a ON a.brand=d.brand AND a.id=d.account
         JOIN revisions r ON r.brand=d.brand AND r.id=d.doc AND r.revision=d.revision
         WHERE d.state IN ('scheduled','needs_user','preparing','uncertain')
         ORDER BY d.due,d.id`
      )
      .all() as Array<{
      id: string
      brand: string
      brandName: string
      account: string
      platform: string
      accountLabel: string
      handle: string
      engine: string
      due: number
      state: string
      mode: string
      batch_id: string | null
      title: string
    }>
    const watches = c.db
      .prepare(
        `SELECT w.id,w.brand,b.name brandName,w.account,a.platform,a.label accountLabel,a.handle,w.kind,w.url,w.engine,w.interval,w.due,w.error
         FROM watches w
         JOIN brands b ON b.id=w.brand
         JOIN accounts a ON a.brand=w.brand AND a.id=w.account
         WHERE w.interval > 0
         ORDER BY w.due,w.id`
      )
      .all() as Array<{
      id: string
      brand: string
      brandName: string
      account: string
      platform: string
      accountLabel: string
      handle: string
      kind: 'post' | 'trend' | 'account'
      url: string
      engine: string
      interval: number
      due: number | null
      error: string | null
    }>
    const syncs = c.db
      .prepare(
        `SELECT s.id,s.brand,b.name brandName,s.id account,a.platform,
        a.label accountLabel,a.handle,s.minutes,s.due
      FROM account_sync_schedules s
      JOIN brands b ON b.id=s.brand
      JOIN accounts a ON a.brand=s.brand AND a.id=s.id
      WHERE s.due IS NOT NULL ORDER BY s.due,s.id`
      )
      .all() as Array<{
      id: string
      brand: string
      brandName: string
      account: string
      platform: string
      accountLabel: string
      handle: string
      minutes: number
      due: number
    }>
    return { deliveries, watches, syncs, activeJobs: c.queue.list() }
  }),
  'account.open': operation(
    boundAccount.extend({ center: z.boolean().optional(), requestId: id.optional() }),
    (c, a) => {
      const jobId = randomUUID()
      const { requestId, brand } = a
      const send = c.ports.accountOpenProgress
      const report: ReportOpen | undefined =
        requestId && send
          ? (progress) => {
              if (c.active === brand && !c.signal.aborted)
                send({ type: 'account-open', brand, requestId, jobId, account: a.id, progress })
            }
          : undefined
      const opened = withAccount(
        c,
        a,
        'open',
        !!a.center,
        (ctx, l, recheck, address) =>
          openAccount(ctx, l, recheck, address, report, async () => {
            recheck()
            report?.({ stage: 'verify' })
            const checks = await refreshSessions(ctx, brand, { id: a.id }).catch(() => null)
            recheck()
            report?.({ stage: 'verified', status: checks?.get(a.id)?.status ?? 'unchecked' })
          }),
        jobId
      )
      report?.({ stage: 'queued' })
      return opened
    }
  ),
  'account.profileDays': operation(dayRange, (c, a) => profileDays(c, a, link(c, a.brand, a.id))),
  'watch.days': operation(dayRange, (c, a) => watchDays(c, a, validate(c, watch(c, a.brand, a.id)))),
  'account.center': operation(z.strictObject(key), (c, a) => readProfile(c, a.brand, a.id)),
  'account.syncSchedule': operation(z.strictObject(key), (c, a) => scheduleFor(c, a.brand, a.id)),
  'account.setSyncSchedule': operation(scheduleInput, (c, a) =>
    setSchedule(c, a, a.minutes ? link(c, a.brand, a.id) : undefined)
  ),
  'account.sync': operation(syncInput, (c, a) => syncAccount(c, a)),
  'account.profileRefresh': operation(boundAccount, (c, a) =>
    withAccount(c, a, 'discover', true, async (ctx, l, recheck, address) => {
      requireThat(address, 'unsupported')
      return (await captureProfile(ctx, a.brand, a.id, l, recheck, address)).sample
    })
  ),
  'account.profileReview': operation(
    z.strictObject({ ...key, sample: id, accept: z.boolean() }),
    (c, a) => reviewProfile(c, a.brand, a.id, a.sample, a.accept)
  ),
  'account.refreshSessions': operation(z.strictObject(scope), async (c, a) => {
    return (await refreshSessions(c, a.brand)).size
  }),
  'account.verifySession': operation(z.strictObject(key), async (c, a) => {
    const result = (await refreshSessions(c, a.brand, { id: a.id })).get(a.id)
    requireThat(result, 'stale')
    return result
  }),
  'delivery.approve': operation(
    z.strictObject({
      ...briefKey,
      account: id,
      engine: engineId,
      instance: z.string(),
      audience: z.literal('public'),
      due: z.number().int().nullable(),
      permitted: z.literal(true),
      mode: deliveryMode.optional().default('publish')
    }),
    async (c, a) => {
      requireThat(!campaignOwned(c.db, a.brand, a.id), 'forbidden')
      const l = link(c, a.brand, a.account)
      requireThat(!c.ports.site(l).readOnly, 'unsupported')
      const draft = current(c.db, a.brand, a.id, a.revision)
      requireThat(draft.account === a.account)
      const prepared = await prepareDelivery(c, a.brand, { ...draft, ...a })
      const { e, site } = prepared
      const channel = channelFor(l.platform)
      const when = a.due ? new Date(a.due).toLocaleString(c.locale) : c.locale === 'en' ? 'Now' : '现在'
      const description = [
        when,
        ...(channel?.title ? [draft.title] : []),
        draft.body,
        ...draft.attachments.map((id) =>
          String(c.db.prepare('SELECT name FROM assets WHERE id=?').get(id)?.name)
        )
      ].join('\n')
      requireThat(
        await c.ports.approve(
          message(l, e, site, description, a.mode === 'draft' ? 'draft' : 'publish')
        ),
        'canceled'
      )
      const created = Date.now()
      requireThat(a.due === null || a.due > created, 'stale')
      current(c.db, a.brand, a.id, a.revision)
      const deliveryId = recordDelivery(c, a.brand, prepared, a.id, a.revision, created)
      if (!a.due) await runDelivery(c, a.brand, deliveryId, false)
      c.changed()
      return deliveryId
    }
  ),
  'delivery.approveBatch': operation(
    z.strictObject({
      ...scope,
      sessionId: id.optional(),
      artifactIds: z.array(z.string().min(1).max(120)).max(24).optional(),
      title: z.string().max(240).optional().default(''),
      body: z.string().max(250000).optional().default(''),
      attachments: z.array(id).max(12).optional().default([]),
      audience: z.literal('public'),
      permitted: z.literal(true),
      targets: z
        .array(
          z.strictObject({
            account: id,
            engine: engineId,
            instance: z.string().min(1).max(180),
            mode: deliveryMode.default('publish'),
            due: z.number().int().nullable(),
            coverId: id.optional(),
            customTitle: z.string().max(240).optional(),
            customBody: z.string().max(250000).optional()
          })
        )
        .min(1)
        .max(12)
    }),
    async (c, a) => {
      requireThat(new Set(a.targets.map((t) => t.account)).size === a.targets.length, 'duplicate')
      requireThat(!!a.sessionId || !!a.body.trim())
      for (const asset of a.attachments)
        requireThat(
          c.db.prepare('SELECT 1 FROM assets WHERE brand=? AND id=?').get(a.brand, asset),
          'forbidden'
        )
      const rawSession = a.sessionId
        ? await readContentSession(c.db, c.ports.sessionsDir, a.brand, a.sessionId, false)
        : null
      if (rawSession) requireThat(rawSession.messages.length > 0 || rawSession.files.length > 0)
      const selection = rawSession ? resolveSessionArtifactSelection(rawSession, a.artifactIds) : null
      const chatSession = selection?.detail ?? null
      const stagedMedia = selection ? await stageSessionMedia(c, a.brand, selection.files) : []
      const attachments = [...new Set([...stagedMedia, ...a.attachments])].slice(0, 12)
      const baseTitle = chatSession ? chatSession.session.title : a.title
      const baseBody = chatSession ? chatSession.latestMarkdown.trim() || chatSession.transcript : a.body
      const prepared: Array<{
        t: (typeof a.targets)[number]
        l: Link
        site: Site
        e: Engine
        title: string
        body: string
        attachments: string[]
      }> = []
      const stagedCoverAssets = new Map<string, string>()
      for (const t of a.targets) {
        const l = link(c, a.brand, t.account)
        requireThat(t.instance === l.instance, 'stale')
        const site = c.ports.site(l)
        requireThat(!site.readOnly, 'unsupported')
        const channel = channelFor(l.platform)
        if (t.mode === 'draft') requireThat(channel?.draft, 'unsupported')
        const title = t.customTitle ?? baseTitle
        const body = t.customBody ?? baseBody
        let targetAttachments = attachments
        if (t.coverId) {
          requireThat(rawSession, 'invalid')
          const cover = rawSession.covers.find((cv) => cv.id === t.coverId)
          requireThat(cover, 'forbidden')
          let coverAssetId = stagedCoverAssets.get(cover.id)
          if (!coverAssetId) {
            coverAssetId = (await stageSessionCover(c, a.brand, cover)) ?? undefined
            requireThat(coverAssetId, 'invalid')
            stagedCoverAssets.set(cover.id, coverAssetId)
          }
          if (channel?.media === 'cover') {
            targetAttachments = [coverAssetId]
          } else if (channel?.media === 'video') {
            const videos = attachments.filter((assetId) =>
              String(
                c.db.prepare('SELECT mime FROM assets WHERE brand=? AND id=?').get(a.brand, assetId)
                  ?.mime
              ).startsWith('video/')
            )
            targetAttachments = videos.length ? videos : [coverAssetId]
          } else {
            targetAttachments = [coverAssetId, ...attachments.filter((x) => x !== coverAssetId)].slice(
              0,
              12
            )
          }
        }
        if (!chatSession) {
          validatePayloadForAccount(c, a.brand, l.platform, title, body, targetAttachments)
          assertCompliant(c.db, a.brand, l.platform, channel?.title ? title : '', body)
        } else if (channel && targetAttachments.length > 0) {
          const files = targetAttachments.map((assetId) =>
            String(
              c.db.prepare('SELECT mime FROM assets WHERE brand=? AND id=?').get(a.brand, assetId)?.mime
            )
          )
          const problem = channelProblem(channel, 'ok', channel.title ? 'ok' : '', files)
          const allowCoverOnVideo =
            !!t.coverId &&
            channel.media === 'video' &&
            files.length === 1 &&
            files[0].startsWith('image/')
          requireThat(!problem || allowCoverOnVideo)
        }
        const e = await engine(c, a.brand, t.engine)
        prepared.push({ t, l, site, e, title, body, attachments: targetAttachments })
      }
      const summaryLines = prepared.map(
        ({ t, l, e }) =>
          `${l.label} (${l.platform}) · ${t.mode === 'draft' ? 'Draft' : 'Public'} · ${e.destination} · ${t.due ? new Date(t.due).toLocaleString(c.locale) : c.locale === 'en' ? 'Now' : '现在'}`
      )
      const sourceSummary = chatSession
        ? selection && a.artifactIds?.length
          ? `${chatSession.session.title} · ${selection.labels.length} ${c.locale === 'en' ? 'artifacts' : '个产物'}: ${selection.labels.slice(0, 4).join(', ')}`
          : `${chatSession.session.title} · ${chatSession.messages.length} ${c.locale === 'en' ? 'msgs' : '条消息'} · ${chatSession.files.length} ${c.locale === 'en' ? 'files' : '个文件'}`
        : ''
      const sourceLabel = sourceSummary ? `${sourceSummary}\n` : ''
      requireThat(
        await c.ports.approve({
          purpose: prepared.every((p) => p.t.mode === 'draft') ? 'draft' : 'publish',
          platform: prepared[0].l.platform,
          engine: prepared.map((p) => p.e.destination).join(', '),
          engineKey: prepared.map((p) => p.e.key).join(', '),
          target: `${prepared.length} accounts`,
          destination: prepared.map((p) => p.site.url).join('\n'),
          description: sourceLabel + summaryLines.join('\n') + '\n\n' + baseBody.slice(0, 400),
          summary: {
            source: sourceSummary || undefined,
            targets: prepared.map(({ t, l }) => ({
              label: l.label || l.handle,
              platform: l.platform,
              mode: t.mode,
              schedule: t.due
                ? new Date(t.due).toLocaleString(c.locale)
                : c.locale === 'en'
                  ? 'Now'
                  : '立即'
            })),
            preview: baseBody.slice(0, 600)
          }
        }),
        'canceled'
      )
      if (chatSession) {
        for (const item of prepared) {
          if (item.t.customTitle !== undefined || item.t.customBody !== undefined) continue
          const adapted = await adaptSessionForPlatform(item.e, chatSession, item.l.platform)
          item.title = adapted.title
          item.body = adapted.body
          const ch = channelFor(item.l.platform)
          if (ch) {
            const files = item.attachments.map((assetId) =>
              String(
                c.db.prepare('SELECT mime FROM assets WHERE brand=? AND id=?').get(a.brand, assetId)
                  ?.mime
              )
            )
            const problem = channelProblem(ch, item.body, item.title, files)
            const allowNoMedia = files.length === 0 && problem !== 'title' && problem !== 'body'
            const allowCoverOnVideo =
              !!item.t.coverId &&
              ch.media === 'video' &&
              files.length === 1 &&
              files[0].startsWith('image/')
            requireThat(!problem || allowNoMedia || allowCoverOnVideo)
          } else {
            validatePayloadForAccount(
              c,
              a.brand,
              item.l.platform,
              item.title,
              item.body,
              item.attachments
            )
          }
        }
      }
      const created = Date.now()
      const batchId = randomUUID()
      const sourceDocId = randomUUID()
      const createdJobs: Array<{
        id: string
        account: string
        instance: string
        immediate: boolean
        mode: 'publish' | 'draft'
      }> = []
      transaction(c.db, () => {
        c.db.prepare('INSERT INTO documents VALUES(?,?,NULL,NULL)').run(sourceDocId, a.brand)
        c.db
          .prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?,NULL)')
          .run(a.brand, sourceDocId, 1, baseTitle, baseBody, created, JSON.stringify(attachments))
        for (const p of prepared) {
          requireThat(p.t.due === null || p.t.due > created, 'stale')
          requireThat(sum(link(c, a.brand, p.t.account)) === sum(p.l), 'stale')
          assertCompliant(
            c.db,
            a.brand,
            p.l.platform,
            channelFor(p.l.platform)?.title ? p.title : '',
            p.body
          )
          const docId = randomUUID()
          c.db
            .prepare('INSERT INTO documents VALUES(?,?,?,?)')
            .run(docId, a.brand, sourceDocId, p.t.account)
          c.db
            .prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?,NULL)')
            .run(a.brand, docId, 1, p.title, p.body, created, JSON.stringify(p.attachments))
          const deliveryId = randomUUID()
          requireThat(
            c.db
              .prepare(
                `INSERT OR IGNORE INTO deliveries(id,brand,doc,revision,account,binding,engine,identity,instance,due,state,created,batch_id,mode) VALUES(?,?,?,?,?,?,?,?,?,?,'scheduled',?,?,?)`
              )
              .run(
                deliveryId,
                a.brand,
                docId,
                1,
                p.t.account,
                sum(p.l),
                p.t.engine,
                sum(p.e.signature),
                p.l.instance,
                p.t.due ?? created,
                created,
                batchId,
                p.t.mode
              ).changes,
            'duplicate'
          )
          createdJobs.push({
            id: deliveryId,
            account: p.t.account,
            instance: p.l.instance,
            immediate: p.t.due === null,
            mode: p.t.mode
          })
        }
      })
      c.changed()
      const outcomes = await Promise.all(
        createdJobs.map(async (item) => {
          if (!item.immediate) return { id: item.id, account: item.account, state: 'scheduled' }
          try {
            await enqueue(
              c,
              {
                id: item.id,
                brand: a.brand,
                kind: item.mode,
                account: item.account,
                instance: item.instance
              },
              (scoped) => deliver(scoped, job(scoped, a.brand, item.id), true)
            )
            const done = job(c, a.brand, item.id)
            return { id: item.id, account: item.account, state: done.state }
          } catch (err) {
            const failed = job(c, a.brand, item.id)
            return {
              id: item.id,
              account: item.account,
              state: failed.state,
              error: err instanceof Issue ? err.code : 'connection'
            }
          }
        })
      )
      return { batchId, jobs: outcomes }
    }
  ),
  'delivery.resume': operation(z.strictObject(key), async (c, a) => {
    const j = job(c, a.brand, a.id)
    requireThat(j.state === 'needs_user', 'denied')
    const now = Date.now()
    requireThat(
      c.db
        .prepare(
          "UPDATE deliveries SET state='scheduled',due=?,error=NULL WHERE brand=? AND id=? AND state='needs_user'"
        )
        .run(now, a.brand, a.id).changes,
      'stale'
    )
    const resumed = job(c, a.brand, a.id)
    await enqueue(
      c,
      {
        id: resumed.id,
        brand: a.brand,
        kind: resumed.mode === 'draft' ? 'draft' : 'publish',
        account: resumed.account,
        instance: resumed.instance
      },
      (scoped) => deliver(scoped, resumed, true)
    )
    return true
  }),
  'delivery.cancel': operation(
    z.strictObject({
      ...key,
      scheduled: z.strictObject({ account: id, due: z.number().int() }).optional()
    }),
    (c, a) => {
      // A Schedule confirmation must lose a race with the scheduler's claim.
      const update = a.scheduled
        ? c.db
            .prepare(
              `UPDATE deliveries SET state='cancelled'
            WHERE brand=? AND id=? AND state='scheduled' AND account=? AND due=?`
            )
            .run(a.brand, a.id, a.scheduled.account, a.scheduled.due)
        : c.db
            .prepare(
              `UPDATE deliveries SET state='cancelled'
            WHERE brand=? AND id=? AND state IN ('scheduled','preparing','needs_user')`
            )
            .run(a.brand, a.id)
      requireThat(update.changes, 'stale')
      c.queue.cancel(a.id)
      c.changed()
      return true
    }
  ),
  'delivery.delete': operation(z.strictObject(key), (c, a) => {
    const j = job(c, a.brand, a.id)
    requireThat(j.state === 'blocked' || j.state === 'cancelled', 'denied')
    requireThat(
      c.db
        .prepare("DELETE FROM deliveries WHERE brand=? AND id=? AND state IN ('blocked','cancelled')")
        .run(a.brand, a.id).changes,
      'stale'
    )
    c.changed()
    return true
  }),
  'delivery.verify': operation(z.strictObject({ ...key, url }), async (c, a) => {
    const j = job(c, a.brand, a.id)
    requireThat(j.state === 'uncertain', 'denied')
    const { l, e, site } = await live(c, j)
    requireThat(postPath(site, a.url), 'denied')
    const doc = c.db
      .prepare('SELECT title,body,attachments FROM revisions WHERE brand=? AND id=? AND revision=?')
      .get(j.brand, j.doc, j.revision)
    const result = await enqueue(
      c,
      { id: 'verify:' + j.id, brand: a.brand, kind: 'verify', account: j.account, instance: l.instance },
      (scoped) =>
        scoped.ports.session(scoped.signal, l.instance, (run) =>
          verify(
            { run, decide: planner(e), site: { ...site, url: a.url } },
            String(doc?.body),
            JSON.parse(String(doc?.attachments)).length,
            channelFor(l.platform)?.title ? String(doc?.title) : undefined
          )
        )
    )
    receipt(c, j, result)
    c.changed()
    return true
  }),
  'watch.save': operation(
    z.strictObject({
      ...scope,
      account: id,
      engine: engineId,
      kind: mode,
      url,
      interval,
      threshold,
      alertMetric: alertMetric.optional(),
      workflowId: z.string().trim().max(120).nullable().optional(),
      anchor: z.string().trim().max(90).optional(),
      permitted: z.literal(true)
    }),
    async (c, a) => {
      const l = link(c, a.brand, a.account),
        site = watchSite(c.ports.site(l), a.kind, a.url)
      const e = await engine(c, a.brand, a.engine)
      const p = { ...a, id: randomUUID(), binding: sum(l), identity: sum(e.signature) }
      requireThat(
        await c.ports.approve(
          message(
            l,
            e,
            site,
            a.interval
              ? c.locale === 'en'
                ? 'Repeat every ' + a.interval + ' hours'
                : '每 ' + a.interval + ' 小时刷新'
              : c.locale === 'en'
                ? 'Read once'
                : '读取一次',
            'watch'
          )
        ),
        'canceled'
      )
      validate(c, p)
      const watchId = saveWatch(
        c,
        p,
        a.kind,
        a.url,
        a.interval,
        a.threshold,
        a.anchor || null,
        a.workflowId || null,
        a.alertMetric || (a.threshold ? 'likes' : null)
      )
      await enqueue(
        c,
        {
          id: 'watch:' + watchId,
          brand: a.brand,
          kind: a.kind === 'account' ? 'discover' : 'watch',
          account: a.account,
          instance: l.instance
        },
        (scoped) => track(scoped, watch(scoped, a.brand, watchId))
      )
      return watchId
    }
  ),
  'watch.refresh': operation(z.strictObject(key), async (c, a) => {
    const w = watch(c, a.brand, a.id)
    const l = link(c, a.brand, w.account)
    await enqueue(
      c,
      {
        id: 'watch:' + w.id,
        brand: a.brand,
        kind: w.kind === 'account' ? 'discover' : 'watch',
        account: w.account,
        instance: l.instance
      },
      (scoped) => track(scoped, w)
    )
    return true
  }),
  'watch.pause': operation(z.strictObject(key), (c, a) => {
    requireThat(
      c.db.prepare('UPDATE watches SET interval=0,due=NULL WHERE brand=? AND id=?').run(a.brand, a.id)
        .changes
    )
    c.changed()
    return true
  }),
  'comment.seen': operation(z.strictObject({ ...key, key: z.string() }), (c, a) => {
    watch(c, a.brand, a.id)
    requireThat(
      c.db.prepare('UPDATE comments SET seen=1 WHERE watch=? AND key=?').run(a.id, a.key).changes
    )
    c.changed()
    return true
  }),
  'comment.seenAll': operation(z.strictObject({ ...scope, id: id.optional() }), (c, a) => {
    if (a.id) {
      watch(c, a.brand, a.id)
      c.db.prepare('UPDATE comments SET seen=1 WHERE watch=? AND seen=0').run(a.id)
    } else {
      c.db
        .prepare(
          'UPDATE comments SET seen=1 WHERE seen=0 AND watch IN (SELECT id FROM watches WHERE brand=?)'
        )
        .run(a.brand)
    }
    c.changed()
    return true
  }),
  'comment.generateReply': operation(replyInput, (root, a) =>
    withReply(root, a, true, (c, report) =>
      generateReply(c, a.brand, a.engine, report, () => {
        const { w, l, site, target } = replyContext(c, a)
        const binding = sum(l)
        return {
          binding,
          platform: l.platform,
          comment: target.body,
          post: replyPost(c, a.brand, w.account, l.instance, site, binding)
        }
      })
    )
  ),
  'comment.pending': operation(
    z.strictObject({ ...key, commentKey: z.string().min(1).max(512) }),
    (c, a) => {
      const w = watch(c, a.brand, a.id)
      const pending = c.db
        .prepare(
          "SELECT pending_text FROM reply_attempts WHERE brand=? AND account=? AND watch=? AND thread=? AND state='uncertain'"
        )
        .get(a.brand, w.account, w.id, a.commentKey)
      return pending ? String(pending.pending_text) : null
    }
  ),
  'comment.reply': operation(
    replyInput.extend({
      text: z.string().trim().min(1).max(1000),
      verifyOnly: z.boolean().optional(),
      permitted: z.literal(true)
    }),
    (root, a) =>
      withReply(root, a, false, async (c, report, preview) => {
        const { w, target, l, site, selected, comment } = replyContext(c, a)
        const digest = sum(a.text)
        const targetDigest = sum([target.author, target.body, comment.remote_id])
        const prior = c.db
          .prepare(
            "SELECT * FROM reply_attempts WHERE brand=? AND account=? AND url=? AND thread=? AND (state='uncertain' OR digest=?) ORDER BY state='uncertain' DESC LIMIT 1"
          )
          .get(a.brand, w.account, w.url, a.commentKey, digest)
        if (a.verifyOnly) {
          requireThat(
            prior?.state === 'uncertain' &&
              prior.binding === sum(l) &&
              prior.watch === w.id &&
              prior.digest === digest &&
              prior.target === targetDigest,
            'stale'
          )
        } else
          requireThat(!prior, prior?.state === 'verified' ? 'reply-unavailable' : 'reply-unconfirmed')
        const profile =
          l.platform === 'douyin' && !l.accountId ? readProfile(c, a.brand, w.account) : null
        report('engine')
        const e = await engine(c, a.brand, a.engine)
        const plan = { ...w, binding: sum(l), identity: sum(e.signature), engine: a.engine }
        const recheck = (ctx: Context) => {
          validate(ctx, plan)
          const liveWatch = watch(ctx, a.brand, w.id)
          requireThat(
            liveWatch.kind === 'post' &&
              liveWatch.account === w.account &&
              liveWatch.url === w.url &&
              selected()?.remote_id === comment.remote_id,
            'stale'
          )
          if (profile)
            requireThat(readProfile(ctx, a.brand, w.account)?.sample === profile.sample, 'stale')
        }
        report('approve')
        const approval = message(
          l,
          e,
          site,
          a.verifyOnly
            ? c.locale === 'zh-CN'
              ? '仅核对已有回复，不发送'
              : 'Check existing reply without sending'
            : a.text,
          a.verifyOnly ? 'watch' : 'reply'
        )
        requireThat(
          await c.ports.approve({
            ...approval,
            summary: { ...approval.summary, source: target.body },
            commentAuthor: target.author
          }),
          'canceled'
        )
        const replyId = a.verifyOnly ? String(prior!.id) : 'reply:' + randomUUID()
        c.signal.throwIfAborted()
        report('account')
        recheck(c)
        const { e: approved } = await live(c, plan)
        if (profile)
          await verifyDouyinSelf(c, l, () => recheck(c), profile.details.publicId, undefined, false)
        const result = await c.ports
          .session(c.signal, l.instance, async (run) => {
            const checkSession = async () => {
              if (!l.accountId) {
                const raw = await run('browser.sessions.list', { site: site.origin })
                const peers = listAccounts(c.db, a.brand).filter(
                  (row) => row.instance === l.instance && row.platform === l.platform
                )
                const account = peers.find((row) => row.id === w.account)
                requireThat(account, 'stale')
                const status = statusFor(raw, account, peers)
                requireThat(
                  status === 'signed-in' || (profile && status === 'browser-signed-in'),
                  'denied'
                )
              }
              recheck(c)
            }
            await checkSession()
            report('open')
            return replyToPost(
              {
                run,
                decide: planner(approved),
                site,
                signal: c.signal,
                startPreview: preview
                  ? (tab, allowed) =>
                      startSyncPreview(c, l, () => recheck(c), preview, tab, run, allowed)
                  : undefined
              },
              a.text,
              async () => {
                await live(c, plan)
                await checkSession()
                requireThat(!a.verifyOnly, 'denied')
                const reserved = c.db
                  .prepare(
                    `INSERT OR IGNORE INTO reply_attempts(id,brand,account,watch,url,thread,binding,target,digest,pending_text,state,started)
              VALUES(?,?,?,?,?,?,?,?,?,?,'uncertain',?)`
                  )
                  .run(
                    replyId,
                    a.brand,
                    w.account,
                    w.id,
                    w.url,
                    a.commentKey,
                    sum(l),
                    targetDigest,
                    digest,
                    a.text,
                    Date.now()
                  )
                requireThat(reserved.changes === 1, 'reply-unconfirmed')
                return replyId
              },
              {
                author: target.author,
                body: target.body,
                remoteId: String(comment.remote_id || ''),
                sender: profile?.details.name || l.label
              },
              report,
              a.verifyOnly
            )
          })
          .catch((error) => {
            if (!a.verifyOnly && error instanceof Issue && error.code === 'reply-unavailable')
              c.db.prepare("DELETE FROM reply_attempts WHERE id=? AND state='uncertain'").run(replyId)
            throw error
          })
        try {
          recheck(c)
          requireThat(
            c.db
              .prepare(
                "UPDATE reply_attempts SET state='verified',pending_text=NULL,evidence=? WHERE id=? AND state='uncertain'"
              )
              .run(result.revision, replyId).changes === 1,
            'reply-unconfirmed'
          )
        } catch {
          throw new Issue('reply-unconfirmed')
        }
        report('save')
        try {
          const saved = c.db
            .prepare('UPDATE comments SET seen=1 WHERE watch=? AND key=? AND author=? AND body=?')
            .run(w.id, a.commentKey, target.author, target.body)
          requireThat(saved.changes === 1, 'reply-save-failed')
          c.changed()
        } catch {
          throw new Issue('reply-save-failed')
        }
        return result
      })
  ),
  'social.next': operation(
    z.strictObject(scope),
    (c, a) =>
      dueBriefings(c.db, Date.now()).some((plan) => plan.brand === a.brand) ||
      !!dueCheckpoint(c, a.brand, Date.now()) ||
      !!c.db
        .prepare(
          "SELECT id FROM deliveries WHERE brand=? AND state='scheduled' AND due<=? UNION ALL SELECT id FROM watches WHERE brand=? AND due<=? AND interval>0 LIMIT 1"
        )
        .get(a.brand, Date.now(), a.brand, Date.now())
  ),
  'social.due': operation(
    z.strictObject(scope),
    async (c, a) => {
      if (c.schedulesPaused?.()) return false
      const now = Date.now()
      const next = c.db
        .prepare(
          "SELECT * FROM deliveries WHERE brand=? AND state='scheduled' AND due<=? ORDER BY due LIMIT 1"
        )
        .get(a.brand, now) as Job | undefined
      if (next) {
        await enqueue(
          c,
          {
            id: next.id,
            brand: a.brand,
            kind: next.mode === 'draft' ? 'draft' : 'publish',
            account: next.account,
            instance: next.instance
          },
          (scoped) => deliver(scoped, next)
        )
        return true
      }
      const checkpoint = dueCheckpoint(c, a.brand, now)
      if (checkpoint) return runCheckpoint(c, checkpoint)
      const w = c.db
        .prepare('SELECT * FROM watches WHERE brand=? AND due<=? AND interval>0 ORDER BY due LIMIT 1')
        .get(a.brand, now) as Watch | undefined
      const schedule = c.db
        .prepare('SELECT * FROM account_sync_schedules WHERE brand=? AND due<=? ORDER BY due LIMIT 1')
        .get(a.brand, now) as Schedule | undefined
      if (schedule && (!w || schedule.due! <= w.due!)) {
        return runScheduledSync(c, schedule, async () => {
          const result = await syncAccount(
            c,
            {
              brand: a.brand,
              id: schedule.id,
              instance: schedule.instance,
              workId: schedule.work_id || null,
              profile: !!schedule.reference,
              requestId: randomUUID()
            },
            schedule
          )
          return result.session
        })
      }
      if (!w) {
        const daily = dueBriefings(c.db, now).find((plan) => plan.brand === a.brand)
        if (daily) {
          await briefing.due(c, daily)
          return true
        }
        return runDuePlatformTrend(c, a.brand)
      }
      const l = link(c, a.brand, w.account)
      await enqueue(
        c,
        {
          id: 'watch:' + w.id,
          brand: a.brand,
          kind: w.kind === 'account' ? 'discover' : 'watch',
          account: w.account,
          instance: l.instance
        },
        (scoped) => track(scoped, w)
      )
      return true
    },
    { timeoutMs: 15 * 60000 }
  ),
  'automation.bind': operation(
    z.strictObject({
      ...scope,
      engine: engineId.nullable(),
      instance: z.string().trim().min(1).max(180).nullable()
    }),
    async (c, a) => {
      const settingKey = 'automation_binding:' + a.brand
      if (!a.engine || !a.instance) {
        c.db.prepare('DELETE FROM settings WHERE name=?').run(settingKey)
        c.changed()
        return null
      }
      await engine(c, a.brand, a.engine)
      const binding: AutomationBinding = {
        engine: a.engine,
        instance: a.instance,
        status: 'bound',
        verifiedAt: null
      }
      setPref(c.db, settingKey, JSON.stringify(binding))
      c.changed()
      return binding
    }
  ),
  'automation.test': operation(z.strictObject(scope), async (c, a) => {
    const settingKey = 'automation_binding:' + a.brand
    const raw = pref(c.db, settingKey)
    requireThat(raw, 'denied')
    const binding = JSON.parse(raw) as AutomationBinding
    try {
      const browser = await c.ports.detect(c.signal)
      const inst = browser.instances.find((x) => x.id === binding.instance)
      requireThat(inst, 'connection')
      const e = await engine(c, a.brand, binding.engine)
      const decide = planner(e)
      const answer = await decide(
        'Confirm readiness to drive dsphere-agent MCP in DSphere Browser without opening any website',
        ['ready'],
        { instance: inst.name, transport: 'dsphere-agent-mcp' }
      )
      requireThat(answer === 'ready', 'denied')
      const verifiedAt = Date.now()
      const next: AutomationBinding = { ...binding, status: 'verified', verifiedAt }
      setPref(c.db, settingKey, JSON.stringify(next))
      c.changed()
      return {
        status: 'verified' as const,
        verifiedAt,
        engine: e.destination,
        instanceName: inst.name
      }
    } catch (err) {
      setPref(c.db, settingKey, JSON.stringify({ ...binding, status: 'error' }))
      c.changed()
      throw err
    }
  }),
  'automation.sync': operation(z.strictObject(scope), async (c, a) => {
    const settingKey = 'automation_binding:' + a.brand
    const raw = pref(c.db, settingKey)
    requireThat(raw, 'denied')
    const binding = JSON.parse(raw) as AutomationBinding
    const browser = await c.ports.detect(c.signal)
    const inst = browser.instances.find((x) => x.id === binding.instance)
    requireThat(inst, 'connection')
    await engine(c, a.brand, binding.engine)
    const checks = await refreshSessions(c, a.brand, { instance: binding.instance, browser })
    const verifiedAccounts = [...checks.values()].filter((check) => check.status === 'signed-in').length
    const watches = c.db
      .prepare('SELECT * FROM watches WHERE brand=? ORDER BY rowid DESC LIMIT 10')
      .all(a.brand) as Watch[]
    let refreshedWatches = 0
    let failedWatches = 0
    for (const w of watches) {
      try {
        const l = link(c, a.brand, w.account)
        if (l.instance !== binding.instance) continue
        await enqueue(
          c,
          {
            id: 'sync:' + w.id,
            brand: a.brand,
            kind: w.kind === 'account' ? 'discover' : 'watch',
            account: w.account,
            instance: l.instance
          },
          (scoped) => track(scoped, w)
        )
        refreshedWatches++
      } catch {
        failedWatches++
      }
    }
    c.changed()
    return { verifiedAccounts, refreshedWatches, failedWatches }
  }),
  ...trendOps
}
