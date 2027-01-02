import { useThread } from './thread'
import { ReplyProgress, useReplyProgress } from './ReplyProgress'
import { agentFor, canUseAgent } from '../../shared/agents'
import { ConfirmDialog } from './ConfirmDialog'
import { Drawer } from './Drawer'
import { channelFor, postExamples } from '../../shared/channels'
import { readRoutes } from '../../shared/sources'
import { useEffect, useRef, useState } from 'react'
import { ScheduleCalendar } from './ScheduleCalendar'
import {
  Clock,
  Plus,
  RefreshCw,
  Sparkles,
  Undo2,
  Send,
  Pause,
  Check,
  Copy,
  Play,
  MessageSquare,
  Bell,
  Trash2
} from 'lucide-react'
import { tools, platforms } from '../../shared/catalog'
import type { Output } from '../../shared/api'
import {
  brand,
  state,
  t,
  run,
  runBackground,
  call,
  go,
  notify,
  scanAgents,
  openQueueComposer,
  openCampaignFromIdea
} from './state'
import { AccountName, DS, ProfileName, Tool } from './Identity'
import { AccountCombobox, EngineCombobox } from './Combobox'
import type { Account } from '../../shared/types'
export { Dashboard } from './Dashboard'

export const accountAutomated = (a: Account) =>
  !!a.instance &&
  !a.pending &&
  ((!!channelFor(a.platform) && !channelFor(a.platform)?.manual) ||
    a.platform === 'bluesky' ||
    (a.platform === 'mastodon' && (a.handle || a.label).toLowerCase().endsWith('@mastodon.social')))

export const accountMonitorable = (a: Account) =>
  accountAutomated(a) || (!!a.instance && !a.pending && !!readRoutes[a.platform])

const date = (ms: number) => new Date(ms).toLocaleString(state.getState().data!.locale)
type Summary = Output<'social.list'>
const route = (a?: Account) =>
  channelFor(a?.platform || '')?.origin ??
  (a && readRoutes[a.platform]
    ? new URL(platforms.find((p) => p.id === a.platform)!.home).origin
    : a?.platform === 'mastodon'
      ? 'https://mastodon.social'
      : 'https://bsky.app')

function Handoff({ url }: { url: string }) {
  return (
    <>
      <small>
        {t(
          'Open this address yourself in the matching DSphere account. Manual actions do not create verified records.',
          '请在对应的 DSphere 账号中自行打开此网址。手动操作不会生成已核实记录。'
        )}
      </small>
      <input aria-label={t('Manual destination', '手动操作地址')} value={url} readOnly />
      <button
        onClick={() =>
          run(async () => {
            await navigator.clipboard.writeText(url)
            notify(t('Address copied', '网址已复制'))
          })
        }
      >
        {t('Copy address', '复制网址')}
      </button>
    </>
  )
}

export function Identity({ id }: { id: string }) {
  const p = state((s) => s.data?.profiles.find((x) => x.id === id))
  const agent = agentFor(id.replace(/^guided:/, ''))
  return agent ? (
    <span className="stack">
      <Tool item={agent} />
      {id.startsWith('guided:') && <small>{t('Reselect agent', '请重新选择智能体')}</small>}
    </span>
  ) : p ? (
    <ProfileName p={p} />
  ) : (
    <small>{t('Profile unavailable', '配置不可用')}</small>
  )
}

export function useEngineReady(id: string) {
  const { data, agentResults, agentScan } = state()
  return (
    !!data?.profiles.some((p) => p.id === id) ||
    canUseAgent(id, agentResults, agentScan === 'ready', !!data?.agentServices[id])
  )
}

export function Engines({ id, pick }: { id: string; pick: (id: string) => void }) {
  const { data, agentResults, agentScan } = state()
  const needsSetup = tools.some((tool) => {
    const record = agentResults?.find((row) => row.id === tool.id && row.detected)
    return !!record && !record.direct && !data?.agentServices[tool.id]
  })
  const ready = useEngineReady(id)
  return (
    <div className="engineList">
      <EngineCombobox value={id} onChange={pick} />
      {id && !ready && (
        <small>
          {t(
            'Selected engine unavailable. Scan again or select another engine.',
            '所选引擎不可用，请重新扫描或选择其他引擎。'
          )}
        </small>
      )}
      <div className="row">
        {needsSetup && (
          <button type="button" className="sm ghost" onClick={() => go('engines', 'local')}>
            {t('Agent settings', '智能体设置')}
          </button>
        )}
        <button type="button" className="sm ghost" onClick={() => go('engines', 'providers')}>
          {t('Models', '模型')}
        </button>
        <button
          type="button"
          className="sm ghost"
          disabled={agentScan === 'scanning'}
          onClick={scanAgents}
        >
          {agentScan === 'scanning' ? t('Scanning…', '扫描中…') : t('Scan agents', '扫描智能体')}
        </button>
      </div>
      {agentScan === 'failed' && <small>{t('Scan failed. Try again.', '扫描失败，请重试。')}</small>}
    </div>
  )
}

function Permit({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="consent">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      {t(
        'I have permission to automate this account and destination.',
        '我已获准对该账号和目的地执行自动化操作。'
      )}
    </label>
  )
}

export function JobCard({
  j,
  reload,
  onInspect
}: {
  j: Summary['jobs'][number]
  reload: () => Promise<void>
  onInspect?: (id: string) => void
}) {
  const { data, activeJobs } = state()
  const [url, change] = useState(''),
    [verifying, verify] = useState(false),
    [confirmDelete, setConfirmDelete] = useState(false)
  const account = data!.accounts.find((a) => a.id === j.account)
  const live = activeJobs.find((a) => a.id === j.id)
  const effectiveState = live
    ? live.stage === 'waiting-auth'
      ? 'waiting_auth'
      : live.stage === 'queued'
        ? 'queued'
        : 'running'
    : j.state
  const names: Record<string, string> = {
    queued: t('Queued', '排队中'),
    running: t('Running', '执行中'),
    waiting_auth: t('Waiting for sign-in', '等待登录中'),
    scheduled: t('Scheduled', '已计划'),
    preparing: t('Preparing', '准备中'),
    needs_user: t('Sign-in required', '需要登录验证'),
    drafted: t('Saved as draft', '已保存草稿'),
    verified: t('Verified', '已核实'),
    uncertain: t('Unconfirmed · do not retry', '结果未知 · 请勿重试'),
    blocked: t('Blocked before submission', '提交前已阻止'),
    cancelled: t('Canceled', '已取消')
  }
  const canResume = !live && j.state === 'needs_user'
  const canCancel = !live && ['scheduled', 'preparing', 'needs_user'].includes(j.state)
  const canDelete = !live && (j.state === 'blocked' || j.state === 'cancelled')
  const hasHoverActions = canResume || canCancel || canDelete
  const latestStep = live?.step || j.progress?.[j.progress.length - 1]?.label
  const interactive = !!onInspect
  return (
    <div
      className={'job' + (interactive ? ' clickable' : '')}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? t('View publishing progress', '查看发布进度') : undefined}
      onClick={interactive ? () => onInspect(j.id) : undefined}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.target !== e.currentTarget) return
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onInspect(j.id)
              }
            }
          : undefined
      }
    >
      <div className="row">
        {account ? <AccountName account={account} /> : <b>{j.account}</b>}
        <Identity id={j.engine} />
        <small>
          {j.mode === 'draft' ? t('Draft', '草稿') : t('Public', '公开')} · v{j.revision} ·{' '}
          {date(j.attempt || j.due)}
        </small>
        {j.batch_id && <span className="pill muted">{t('Batch', '批量')}</span>}
        <span className="push" />
        <div className={'jobRight' + (hasHoverActions ? ' hasActions' : '')}>
          <span
            className={
              'jobStatus pill ' +
              (effectiveState === 'verified' ||
              effectiveState === 'drafted' ||
              effectiveState === 'running'
                ? 'ok'
                : effectiveState === 'waiting_auth' ||
                    effectiveState === 'needs_user' ||
                    effectiveState === 'uncertain' ||
                    effectiveState === 'blocked'
                  ? 'warn'
                  : 'muted')
            }
          >
            <span
              className={
                'dot ' +
                (effectiveState === 'verified' ||
                effectiveState === 'drafted' ||
                effectiveState === 'running'
                  ? 'online'
                  : effectiveState === 'waiting_auth' ||
                      effectiveState === 'needs_user' ||
                      effectiveState === 'uncertain' ||
                      effectiveState === 'blocked'
                    ? 'warn'
                    : '')
              }
            />
            {names[effectiveState] || effectiveState}
          </span>
          {hasHoverActions && (
            <div className="jobHoverActions">
              {canResume && (
                <button
                  className="primary sm"
                  onClick={(e) => {
                    e.stopPropagation()
                    void runBackground(async () => {
                      await call('delivery.resume', { brand: brand(), id: j.id })
                      await reload()
                      notify(t('Delivery resumed', '已继续执行发布'))
                    })
                  }}
                >
                  <Play />
                  {t('Resume', '继续')}
                </button>
              )}
              {canCancel && (
                <button
                  className="sm"
                  onClick={(e) => {
                    e.stopPropagation()
                    void run(async () => {
                      await call('delivery.cancel', { brand: brand(), id: j.id })
                      await reload()
                    })
                  }}
                >
                  {t('Cancel', '取消')}
                </button>
              )}
              {canDelete && (
                <button
                  className="sm"
                  aria-label={t('Delete job', '删除任务')}
                  onClick={(e) => {
                    e.stopPropagation()
                    setConfirmDelete(true)
                  }}
                >
                  <Trash2 />
                  {t('Delete', '删除')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {confirmDelete && (
        <ConfirmDialog
          title={t('Delete this job?', '确认删除此任务？')}
          message={t(
            'This permanently removes the blocked or canceled delivery job and its step history from Publish Queue.',
            '此操作将永久从发布队列中移除该已阻止或已取消的任务及其执行记录，且无法撤销。'
          )}
          confirmLabel={t('Delete job', '确认删除')}
          close={() => setConfirmDelete(false)}
          onConfirm={() =>
            run(async () => {
              await call('delivery.delete', { brand: brand(), id: j.id })
              setConfirmDelete(false)
              await reload()
              notify(t('Job deleted', '已删除任务'))
            })
          }
        />
      )}
      {j.campaignTitle && (
        <small>
          {t('Campaign', '内容企划')} · {j.campaignTitle}
        </small>
      )}
      {live?.stage === 'waiting-auth' && (
        <small className="alert">
          {t(
            'Waiting for you to sign in on DSphere Browser. Keep the tab open — publishing will continue automatically.',
            '正在等待您在 DSphere 浏览器中完成登录。请保持页面打开，登录完成后将自动继续发布。'
          )}
        </small>
      )}
      {!live && j.state === 'needs_user' && (
        <small className="alert">
          {t(
            'DSphere Browser encountered a sign-in or verification challenge. Complete it in DSphere Browser, then click Resume.',
            'DSphere 浏览器遇到登录或安全验证，请先在浏览器中完成验证，然后点击“继续”。'
          )}
        </small>
      )}
      {live && live.stage !== 'waiting-auth' && latestStep && <small>{latestStep}</small>}
      {!live && j.state === 'blocked' && (
        <small>
          {t(
            'Stopped safely before submission. Click to inspect the failed step and error reason.',
            '已在提交前安全停止。点击卡片查看具体停止步骤与原因。'
          )}
        </small>
      )}
      {j.reference && (
        <div className="urlRow" onClick={(e) => e.stopPropagation()}>
          <span title={j.reference}>{j.reference}</span>
          <button
            className="sm ghost"
            type="button"
            aria-label={t('Copy verified URL', '复制已核实网址')}
            onClick={() =>
              run(async () => {
                await navigator.clipboard.writeText(j.reference!)
                notify(t('URL copied', '已复制网址'))
              })
            }
          >
            <Copy />
            {t('Copy', '复制')}
          </button>
        </div>
      )}
      {j.state === 'uncertain' && (
        <div className="row">
          <button
            className="sm"
            onClick={(e) => {
              e.stopPropagation()
              change('')
              verify(true)
            }}
          >
            {t('Verify published URL…', '核查已发布网址…')}
          </button>
        </div>
      )}
      {verifying && account && (
        <Drawer title={t('Verify published post', '核查已发布内容')} close={() => verify(false)}>
          <div className="form">
            <AccountName account={account} />
            <label>
              {t('Exact published URL', '已发布内容的完整网址')}
              <input
                type="url"
                placeholder="https://"
                value={url}
                onChange={(e) => change(e.target.value)}
              />
            </label>
            <button
              className="primary"
              disabled={!url.trim()}
              onClick={() =>
                runBackground(async () => {
                  await call('delivery.verify', { brand: brand(), id: j.id, url })
                  verify(false)
                  await reload()
                  notify(t('Post verified', '已核实发布结果'))
                })
              }
            >
              {t('Verify only', '仅核查')}
            </button>
          </div>
        </Drawer>
      )}
    </div>
  )
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null
  const pts = [...values].reverse()
  const min = Math.min(...pts),
    max = Math.max(...pts)
  const span = max - min || 1
  const coords = pts
    .map((v, i) => `${(i / (pts.length - 1)) * 120},${26 - ((v - min) / span) * 22}`)
    .join(' ')
  return (
    <svg className="sparkline" viewBox="0 0 120 28" aria-label={t('Metric trend', '指标趋势')}>
      <polyline fill="none" stroke="currentColor" strokeWidth="2" points={coords} />
    </svg>
  )
}

function WatchForm({
  existing,
  kind,
  close,
  reload
}: {
  existing?: Summary['watches'][number]
  kind: 'post' | 'trend' | 'account'
  close: () => void
  reload: () => Promise<void>
}) {
  const { data } = state()
  const [id, select] = useState(existing?.account || ''),
    [engine, pick] = useState(existing?.engine || data?.automationBinding?.engine || ''),
    [url, change] = useState(() => existing?.url || ''),
    [interval, repeat] = useState<0 | 1 | 24>(
      existing?.interval === 24 ? 24 : existing?.interval === 1 ? 1 : 0
    ),
    [threshold, limit] = useState(String(existing?.threshold ?? '')),
    [metricKey, setMetricKey] = useState<'likes' | 'views' | 'reads' | 'comments' | 'shares' | 'saves'>(
      (existing?.alert_metric as 'likes') || 'likes'
    ),
    [workflowId, setWorkflowId] = useState(existing?.workflow_id || ''),
    [ok, allow] = useState(false)
  const [anchor, sample] = useState(existing?.anchor || '')
  const accounts = data!.accounts.filter(
    (a) => accountMonitorable(a) || !!channelFor(a.platform)?.manual
  )
  const ready = useEngineReady(engine)
  const active = accounts.find((a) => a.id === id)
  const channel = channelFor(active?.platform || '')
  const manual = !!channel?.manual
  useEffect(() => {
    allow(false)
  }, [id, engine, url, interval, threshold, metricKey, anchor, workflowId])

  function defaultUrl(a: Account) {
    const ch = channelFor(a.platform)
    if (kind === 'trend')
      return (
        route(a) +
        (ch?.trend ||
          readRoutes[a.platform]?.trend ||
          (a.platform === 'mastodon' ? '/explore' : '/search'))
      )
    if (kind === 'account') {
      if (ch?.feed) return ch.feed
      const handle = (a.handle || a.label).replace(/^@/, '')
      if (a.platform === 'bluesky') return route(a) + '/profile/' + handle.toLowerCase()
      if (a.platform === 'mastodon') return route(a) + '/@' + handle.split('@')[0].toLowerCase()
      return (
        route(a) +
        (ch?.profile || readRoutes[a.platform]?.profile || '/') +
        (a.handle || a.label).replace(/^@/, '')
      )
    }
    return ''
  }

  return (
    <Drawer
      title={
        existing
          ? t('Edit monitor', '编辑监测项')
          : kind === 'trend'
            ? t('Watch trends', '监测趋势')
            : kind === 'account'
              ? t('Account feed', '账号内容列表')
              : t('Monitor post', '监测内容')
      }
      close={close}
    >
      <div className="stacked">
        <div className="formSection">
          <h3>{t('Connected DSphere account', '已绑定 DSphere 账号')}</h3>
          {accounts.length > 0 ? (
            <AccountCombobox
              accounts={accounts.filter((a) => !existing || a.id === existing.account)}
              value={id}
              disabled={!!existing}
              ariaLabel={t('Connected DSphere account', '已绑定 DSphere 账号')}
              onChange={(nextId) => {
                const next = accounts.find((a) => a.id === nextId)
                select(nextId)
                sample('')
                change(next ? defaultUrl(next) : '')
              }}
            />
          ) : (
            <>
              <small>
                {t(
                  'Bind a supported account to DSphere Browser or Work Portal first.',
                  '请先在账号管理中将账号绑定到 DSphere 浏览器或工作门户。'
                )}
              </small>
              <button onClick={() => go('accounts')}>{t('Accounts', '账号管理')}</button>
            </>
          )}
          {manual ? null : (
            <>
              <label>
                {kind === 'trend'
                  ? t('Explore page', '趋势页')
                  : kind === 'account'
                    ? t('Account content / creator feed URL', '账号主页或创作者内容页网址')
                    : t('Exact post URL', '内容网址')}
                <input
                  value={url}
                  type="url"
                  readOnly={!!existing || !!(!!channel && kind === 'trend')}
                  placeholder={
                    active
                      ? route(active) + (kind === 'post' ? postExamples[active.platform] || '' : '')
                      : 'https://'
                  }
                  onChange={(e) => change(e.target.value)}
                />
              </label>
              <label>
                {t('Words from one visible row (optional)', '某条记录中的文字（可选）')}
                <input value={anchor} maxLength={90} onChange={(e) => sample(e.target.value)} />
              </label>
              <label>
                {t('Saved DSphere workflow ID (optional)', '复用的 DSphere 工作流 ID（可选）')}
                <input
                  value={workflowId}
                  maxLength={120}
                  onChange={(e) => setWorkflowId(e.target.value)}
                  placeholder={t(
                    'Leave blank for automatic wizard collection',
                    '留空则自动使用采集向导'
                  )}
                />
              </label>
              <label>
                {t('Refresh', '刷新频率')}
                <select value={interval} onChange={(e) => repeat(Number(e.target.value) as 0 | 1 | 24)}>
                  <option value={0}>{t('Once', '一次')}</option>
                  <option value={1}>{t('Hourly', '每小时')}</option>
                  <option value={24}>{t('Daily', '每天')}</option>
                </select>
              </label>
              {kind === 'post' && (
                <div className="row">
                  <label className="push">
                    {t('Alert metric', '提醒指标')}
                    <select
                      value={metricKey}
                      onChange={(e) => setMetricKey(e.target.value as typeof metricKey)}
                    >
                      <option value="likes">{t('Likes', '点赞')}</option>
                      <option value="views">{t('Views', '播放')}</option>
                      <option value="reads">{t('Reads', '阅读')}</option>
                      <option value="comments">{t('Comments', '评论')}</option>
                      <option value="shares">{t('Shares', '分享')}</option>
                      <option value="saves">{t('Saves', '收藏')}</option>
                    </select>
                  </label>
                  <label className="push">
                    {t('Threshold (optional)', '提醒阈值（可选）')}
                    <input
                      type="number"
                      min="1"
                      value={threshold}
                      onChange={(e) => limit(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </>
          )}
        </div>
        <div className="form formSection">
          {manual && channel ? (
            <>
              <h3>{t('Manual check only', '仅限手动查看')}</h3>
              <Handoff url={channel.origin + (kind === 'trend' ? channel.trend : '/')} />
              <button onClick={close}>{t('Close', '关闭')}</button>
            </>
          ) : (
            <>
              <h3>{t('Monitoring engine', '监测引擎')}</h3>
              <Engines id={engine} pick={pick} />
              <small>
                {t(
                  'Read-only DSphere collection persisted in the local database. Runs automatically in background scheduler when recurring.',
                  '通过 DSphere 只读采集并持久化至本地数据库。开启定时后由后台调度器自动执行。'
                )}
              </small>
              <Permit value={ok} onChange={allow} />
              <div className="row">
                <button onClick={close}>{t('Cancel', '取消')}</button>
                <button
                  className="primary"
                  disabled={!ok || !active || !ready || !url}
                  onClick={() =>
                    runBackground(async () => {
                      try {
                        await call('watch.save', {
                          brand: brand(),
                          account: id,
                          engine,
                          anchor,
                          kind,
                          url,
                          interval,
                          threshold: threshold ? Number(threshold) : null,
                          alertMetric: threshold ? metricKey : null,
                          workflowId: workflowId.trim() || null,
                          permitted: true
                        })
                        close()
                        notify(t('Monitor saved & refreshed', '监测项已保存并完成采集'))
                      } finally {
                        await reload()
                      }
                    })
                  }
                >
                  {t('Approve and read…', '确认并读取…')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </Drawer>
  )
}

export function postMetricLabels(): Record<string, string> {
  return {
    reads: t('Reads', '阅读'),
    views: t('Views', '播放'),
    recommendations: t('Wow', '在看'),
    reactions: t('Reactions', '心情'),
    likes: t('Likes', '点赞'),
    comments: t('Comments', '评论'),
    shares: t('Shares', '分享'),
    saves: t('Saves', '收藏'),
    reposts: t('Reposts', '转发'),
    reach: t('Reach', '触达'),
    impressions: t('Impressions', '曝光'),
    clicks: t('Clicks', '点击')
  }
}

function WatchCard({ w, reload }: { w: Summary['watches'][number]; reload: () => Promise<void> }) {
  const { data } = state()
  const a = data!.accounts.find((a) => a.id === w.account)
  const [sample, setSample] = useState(0),
    [editing, editWatch] = useState(false)
  const last = w.history[sample] || w.history[0],
    previous = w.history[sample + 1]
  const metrics = postMetricLabels()
  const unseen = w.comments.filter((c) => !c.seen).length
  const alertKey = w.alert_metric || 'likes'
  const alertHit = !!w.threshold && (last?.metrics?.[alertKey] ?? -1) >= w.threshold
  const primarySeries = w.history
    .slice(0, 7)
    .map((h) => h.metrics[alertKey] ?? h.metrics.views ?? h.metrics.reads ?? h.metrics.likes)
    .filter((v): v is number => typeof v === 'number')

  return (
    <div className="watch">
      {editing && (
        <WatchForm existing={w} kind={w.kind} reload={reload} close={() => editWatch(false)} />
      )}
      <div className="row">
        {a ? <AccountName account={a} /> : <b>{w.account}</b>}
        <Identity id={w.engine} />
        {w.kind === 'account' && <span className="pill ok">{t('Account feed', '账号内容列表')}</span>}
        {w.workflow_id && <span className="pill muted">{t('Workflow', '已绑定工作流')}</span>}
        <span className="push" />
        <Sparkline values={primarySeries} />
        <button className="sm ghost" onClick={() => editWatch(true)}>
          {t('Edit monitor', '编辑监测项')}
        </button>
        {w.interval > 0 && (
          <button
            className="sm ghost"
            onClick={() =>
              run(async () => {
                await call('watch.pause', { brand: brand(), id: w.id })
                await reload()
              })
            }
          >
            <Pause />
            {t('Pause', '暂停')}
          </button>
        )}
        <button
          className="sm"
          onClick={() =>
            runBackground(async () => {
              try {
                await call('watch.refresh', { brand: brand(), id: w.id })
                setSample(0)
              } finally {
                await reload()
              }
            })
          }
        >
          <RefreshCw />
          {t('Refresh', '刷新')}
        </button>
      </div>
      <div className="urlRow">
        <span title={w.url}>{w.url}</span>
        <button
          className="sm ghost"
          type="button"
          aria-label={t('Copy source URL', '复制来源网址')}
          onClick={() =>
            run(async () => {
              await navigator.clipboard.writeText(w.url)
              notify(t('URL copied', '已复制网址'))
            })
          }
        >
          <Copy />
        </button>
      </div>
      <div className="row">
        <Clock />
        <small>{w.due ? t('Next · ', '下次 · ') + date(w.due) : t('Manual refresh', '手动刷新')}</small>
        {w.error && (
          <b className="alert">{t('Refresh unavailable · schedule paused', '刷新失败 · 已暂停')}</b>
        )}
        {last && (
          <>
            <select
              style={{ width: 'auto', maxWidth: 220 }}
              aria-label={t('Sample history', '历史记录')}
              value={sample}
              onChange={(e) => setSample(Number(e.target.value))}
            >
              {w.history.map((s, i) => (
                <option key={s.at} value={i}>
                  {date(s.at)}
                </option>
              ))}
            </select>
            <small>
              {last.partial ? t('Partial sample', '部分数据') : t('Saved sample', '已保存样本')}
            </small>
          </>
        )}
      </div>
      {!last ? (
        <small>{t('No verified sample yet.', '暂无核实数据。')}</small>
      ) : w.kind === 'trend' || w.kind === 'account' ? (
        <div className="tableCard">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{w.kind === 'account' ? t('Published post', '已发布内容') : t('Topic', '话题')}</th>
                <th>{w.kind === 'account' ? t('Likes', '点赞') : t('Volume', '热度')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {last.items.map((r, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>
                    {r.topic}
                    {r.url && (
                      <div>
                        <small>{r.url}</small>
                      </div>
                    )}
                  </td>
                  <td>{r.volume || '—'}</td>
                  <td>
                    {w.kind === 'trend' && (
                      <button
                        className="sm"
                        onClick={() =>
                          run(async () => {
                            await navigator.clipboard.writeText(
                              r.topic + '\n\n' + w.url + ' · ' + date(last.at)
                            )
                            notify(t('Trend topic copied', '已复制热点话题'))
                          })
                        }
                      >
                        <Copy />
                        {t('Copy topic', '复制话题')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {alertHit && (
            <b className="alert">
              <Bell /> {metrics[alertKey] || alertKey} {t('threshold reached', '已达到提醒阈值')} (≥
              {w.threshold})
            </b>
          )}
          <div className="stats">
            {Object.entries(metrics)
              .filter(
                ([k]) =>
                  last.metrics[k] !== undefined ||
                  last.display?.[k] !== undefined ||
                  ['views', 'reads', 'likes', 'comments', 'shares', 'saves'].includes(k)
              )
              .map(([k, name]) => {
                const value = last.metrics[k],
                  before = previous?.metrics[k]
                return (
                  <div key={k}>
                    <small>{name}</small>
                    <b>{value ?? last.display?.[k] ?? '—'}</b>
                    {value !== undefined && before !== undefined && (
                      <small>
                        {value - before >= 0 ? '+' : ''}
                        {value - before}
                      </small>
                    )}
                  </div>
                )
              })}
          </div>
          <div className="row">
            <small>
              {t(
                '— means unavailable. Deltas and alerts use exact counts only.',
                '— 表示数据不可用。变化量与阈值提醒仅使用准确计数。'
              )}
            </small>
            <span className="push" />
            {unseen > 0 && (
              <button onClick={() => go('inbox')}>
                <MessageSquare />
                {unseen} {t('unread comments → Inbox', '条未读评论 → 评论收件箱')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export function Monitors({ trend }: { trend: boolean }) {
  const [summary, update] = useState<Summary>({ jobs: [], watches: [] })
  const [openKind, setOpenKind] = useState<'post' | 'trend' | 'account' | null>(null)
  const [accountFilter, setAccountFilter] = useState('')
  const { data, socialTick } = state()

  async function reload() {
    const active = brand()
    const list = await call('social.list', { brand: active })
    if (brand() === active) update(list)
  }

  useEffect(() => {
    void reload().catch(() => notify(t('Load failed', '加载失败'), true))
  }, [data?.active, socialTick])

  const watches = summary.watches.filter((w) => {
    const kindMatch = trend ? w.kind === 'trend' : w.kind === 'post' || w.kind === 'account'
    const accountMatch = !accountFilter || w.account === accountFilter
    return kindMatch && accountMatch
  })

  return (
    <section className="view social">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{trend ? t('Trends', '趋势监测') : t('Monitors', '内容监测')}</h1>
            <small>
              {t(
                'DSphere Browser scraping · Persistent local database history & alerts',
                'DSphere 浏览器采集 · 本地数据库历史趋势与阈值提醒'
              )}
            </small>
          </div>
          <button className="primary" onClick={() => setOpenKind(trend ? 'trend' : 'post')}>
            <Plus />
            {trend ? t('Watch trends', '监测趋势') : t('Monitor post', '监测内容')}
          </button>
        </div>
        {openKind && <WatchForm kind={openKind} close={() => setOpenKind(null)} reload={reload} />}
        {data!.accounts.length > 1 && (
          <div style={{ maxWidth: 320 }}>
            <AccountCombobox
              accounts={data!.accounts}
              value={accountFilter}
              onChange={setAccountFilter}
              includeAllLabel={t('All accounts', '全部账号')}
              ariaLabel={t('Filter by account', '按账号筛选')}
            />
          </div>
        )}
        {watches.map((w) => (
          <WatchCard key={w.id} w={w} reload={reload} />
        ))}
        {!watches.length && (
          <div className="empty">
            <DS />
            <h2>
              {trend
                ? t('Follow a topic feed', '关注平台趋势动态')
                : t('Track accounts and published posts', '跟踪账号与已发布内容')}
            </h2>
            <p>
              {trend
                ? t(
                    'Collect ranked topics from Douyin, Xiaohongshu, Weixin and more, then send directly to Publish Queue.',
                    '采集抖音、小红书、微信等平台热点，并一键进入发布队列。'
                  )
                : t(
                    'Sync account content in Posts, monitor a specific permalink, or publish through Publish Queue.',
                    '在“已发布内容”同步作品、添加单个链接监测，或在“发布队列”发布后自动加入监测。'
                  )}
            </p>
            <button className="primary" onClick={() => setOpenKind(trend ? 'trend' : 'post')}>
              {t('Choose a source', '选择来源')}
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

export type ReplyTarget = {
  watchId: string
  account: Account
  url: string
  commentKey: string
  author: string
  body: string
  engine: string
}

export function CommentReply({
  target,
  close,
  refresh
}: {
  target: ReplyTarget
  close: () => void
  refresh: () => void
}) {
  const { data, profile, busy } = state()
  const { account } = target
  const locale = data!.locale
  const platformName = platforms.find((p) => p.id === account.platform)?.name[locale] ?? account.platform
  const [engine, pick] = useState(target.engine || data?.automationBinding?.engine || profile || '')
  const [text, edit] = useState('')
  const [permitted, permit] = useState(false)
  const ready = useEngineReady(engine)
  const [previous, remember] = useState('')
  const [suggested, setSuggested] = useState(false)
  const [faq, match] = useState<Output<'playbook.matchFaq'>[number]>()
  useEffect(() => {
    let active = true
    void call('playbook.matchFaq', { brand: data!.active, text: target.body.slice(0, 4000) })
      .then((matches) => {
        if (active) match(matches[0])
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [data!.active, target.body])
  const [pending, setPending] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    void call('comment.pending', {
      brand: data!.active,
      id: target.watchId,
      commentKey: target.commentKey
    })
      .then((value) => {
        if (current && value) {
          setPending(value)
          edit(value)
        }
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [data!.active, target.watchId, target.commentKey])
  const editor = useRef<HTMLTextAreaElement>(null)
  const focusDraft = useRef(false)
  const { progress, start, dismiss, dismissDisabled } = useReplyProgress(
    target,
    engine,
    close,
    refresh,
    (draft) => {
      permit(false)
      focusDraft.current = true
      if (draft === undefined) return
      if (draft !== text) remember(text)
      setSuggested(true)
      edit(draft)
    }
  )
  useEffect(() => {
    if (!progress && focusDraft.current) {
      editor.current?.focus()
      focusDraft.current = false
    }
  }, [progress])
  function changeText(value: string) {
    permit(false)
    edit(value)
  }
  return (
    <Drawer
      title={
        progress
          ? progress.drafting
            ? t('Generate reply', '生成回复')
            : t('Reply via DSphere', '通过 DSphere 回复')
          : t('Reply to comment', '回复评论')
      }
      close={dismiss}
      dismissDisabled={dismissDisabled}
      focus="textarea"
      actions={
        !progress && (
          <button
            className="primary"
            disabled={busy || !text.trim() || !ready || (!pending && !permitted)}
            onClick={() => void start(text, !!pending)}
          >
            <Send />
            {pending ? t('Verify only', '仅核对回复') : t('Review reply…', '审核回复…')}
          </button>
        )
      }
    >
      {progress && (
        <ReplyProgress
          target={target}
          engine={engine}
          text={text}
          progress={progress}
          dismiss={dismiss}
        />
      )}
      {pending && !progress && (
        <p role="status">
          {t(
            'An earlier reply is unconfirmed. Check the original thread without sending again.',
            '上次回复结果未知。仅核对原评论下的回复，不会再次发送。'
          )}
        </p>
      )}
      <div className="form commentReply" hidden={!!progress}>
        <div className="row">
          <small>{t('Reply as', '回复账号')}</small>
          <AccountName account={account} />
          <small>· {platformName}</small>
        </div>
        <div className="info">
          <AccountName account={{ ...account, label: target.author }} />
          <p dir="auto">{target.body}</p>
        </div>
        {faq && !pending && (
          <section className="opsStack">
            <b>
              {t('Matched FAQ', '匹配的常见问题')} · {faq.title}
            </b>
            <p>{faq.answer}</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                remember(text)
                changeText(faq.answer)
              }}
            >
              {t('Use as editable draft', '作为可编辑草稿')}
            </button>
          </section>
        )}
        <b>{t('Reply engine', '回复引擎')}</b>
        <div className="replyEngineRow">
          <EngineCombobox
            value={engine}
            onChange={(id) => {
              pick(id)
              permit(false)
            }}
            ariaLabel={t('Reply engine', '回复引擎')}
          />
          <button
            type="button"
            disabled={busy || !ready}
            hidden={!!pending}
            onClick={() => void start()}
          >
            <Sparkles aria-hidden />
            {suggested && text ? t('Regenerate', '重新生成') : t('Generate reply', '生成回复')}
          </button>
        </div>
        {engine && !ready ? (
          <small>{t('Choose an available engine.', '请选择可用的执行引擎。')}</small>
        ) : (
          <small>
            {t(
              'Draft from the saved post and comment. You can edit the reply before sending.',
              '根据已保存的作品和评论生成草稿，发送前可编辑。'
            )}
          </small>
        )}
        <label>
          <span className="row">
            {t('Your reply', '回复内容')}
            <small className="push">{text.length} / 1000</small>
          </span>
          <textarea
            readOnly={!!pending}
            ref={editor}
            rows={5}
            maxLength={1000}
            value={text}
            onChange={(e) => changeText(e.target.value)}
            dir="auto"
          />
        </label>
        {previous && previous !== text && (
          <button
            className="sm ghost restoreReply"
            type="button"
            onClick={() => {
              changeText(previous)
              remember('')
              setSuggested(false)
              editor.current?.focus()
            }}
          >
            <Undo2 aria-hidden />
            {t('Restore previous text', '恢复之前的内容')}
          </button>
        )}
        {!pending && <Permit value={permitted} onChange={permit} />}
        <small>{target.url}</small>
      </div>
    </Drawer>
  )
}

export function Inbox() {
  const target = useThread((s) => s.target)
  const [loaded, finish] = useState(false)
  const focus = useRef<HTMLDivElement>(null)
  const clear = () => useThread.setState({ target: undefined })
  useEffect(() => () => clear(), [])
  useEffect(() => {
    if (loaded && target) focus.current?.focus()
  }, [loaded, target])
  const { data, socialTick } = state()
  const locale = data!.locale
  const [summary, update] = useState<Summary>({ jobs: [], watches: [] })
  const [postTitles, setPostTitles] = useState<Map<string, string>>(new Map())
  const [triageData, setTriageData] = useState<Output<'triage.list'>>({
    triages: [],
    notes: [],
    clusters: []
  })
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'risk' | 'lead' | 'faq' | 'praise' | 'spam'
  >('all')
  const [unreadOnly, setUnreadOnly] = useState(true)
  const [accountFilter, setAccountFilter] = useState('')
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null)

  async function reload() {
    const active = brand()
    const [list, posts, triages] = await Promise.all([
      call('social.list', { brand: active }),
      call('social.posts', { brand: active }).catch(() => []),
      call('triage.list', { brand: active }).catch(() => ({ triages: [], notes: [], clusters: [] }))
    ])
    if (brand() !== active) return
    update(list)
    setTriageData(triages)
    finish(true)
    const titles = new Map<string, string>()
    for (const p of posts) {
      if (p.url && p.title) titles.set(p.account + '\0' + p.url, p.title)
    }
    setPostTitles(titles)
  }

  useEffect(() => {
    void reload().catch(() => {})
  }, [data?.active, socialTick])

  const triageMap = new Map(
    triageData.triages.map((tr) => [tr.watchId + ':' + tr.commentKey, tr] as const)
  )

  const allItems = summary.watches
    .filter((w) => w.kind === 'post' && (!accountFilter || w.account === accountFilter))
    .flatMap((w) => {
      const account = data!.accounts.find((a) => a.id === w.account)
      if (!account) return []
      const platformName =
        platforms.find((p) => p.id === account.platform)?.name[locale] ?? account.platform
      const postTitle = postTitles.get(account.id + '\0' + w.url) || ''
      return w.comments
        .filter((c) => target || !unreadOnly || !c.seen)
        .map((c) => ({
          watch: w,
          account,
          platformName,
          postTitle,
          comment: c,
          triage: triageMap.get(w.id + ':' + c.key)
        }))
    })
    .sort((a, b) => b.comment.firstSeen - a.comment.firstSeen)

  const items = target
    ? allItems.filter(
        (x) =>
          data?.active === target.brand &&
          x.account.id === target.account &&
          x.watch.id === target.watch &&
          x.comment.key === target.key
      )
    : categoryFilter === 'all'
      ? allItems
      : allItems.filter((x) => x.triage?.category === categoryFilter)

  const categoryLabels: Record<string, [string, string, string]> = {
    risk: ['Risk', '负面/客诉', 'danger'],
    lead: ['Lead', '高意向询单', 'info'],
    faq: ['FAQ', '产品咨询', 'warn'],
    praise: ['Praise', '正向互动', 'ok'],
    spam: ['Spam', '低质/广告', '']
  }

  return (
    <section className="view social">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('Comments Inbox', '评论收件箱')}</h1>
            <small>
              {t(
                'Comments collected by DSphere Browser · Local SQLite intent triage makes zero browser calls',
                '汇总 DSphere 浏览器采集的评论 · 本地 SQLite 意向分诊不触发浏览器操作'
              )}
            </small>
          </div>
          <button
            className="sm"
            onClick={() =>
              run(async () => {
                const res = await call('triage.run', { brand: brand() })
                await reload()
                notify(
                  t(
                    `Triaged ${res.triaged} comment(s) locally`,
                    `已在本地完成 ${res.triaged} 条评论分诊`
                  )
                )
              })
            }
          >
            <Sparkles />
            {t('Triage unread', '分诊未读')}
          </button>
          <div className="segmented">
            <button aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>
              {t('Unread', '仅看未读')}
            </button>
            <button aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>
              {t('All', '查看全部')}
            </button>
          </div>
          <button
            disabled={!items.some((x) => !x.comment.seen)}
            onClick={() =>
              run(async () => {
                if (target) {
                  if (items.length !== 1) return
                  await call('comment.seen', { brand: brand(), id: target.watch, key: target.key })
                } else if (accountFilter) {
                  const watchIds = Array.from(
                    new Set(items.filter((x) => !x.comment.seen).map((x) => x.watch.id))
                  )
                  for (const watchId of watchIds) {
                    await call('comment.seenAll', { brand: brand(), id: watchId })
                  }
                } else {
                  await call('comment.seenAll', { brand: brand() })
                }
                await reload()
                notify(t('All comments marked read', '已全部标为已读'))
              })
            }
          >
            <Check />
            {target ? t('Mark read', '标为已读') : t('Mark all read', '全部标为已读')}
          </button>
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="segmented" role="group" aria-label={t('Filter by intent', '按意向筛选')}>
            {(
              [
                ['all', t('All', '全部')],
                ['risk', t('Risk', '客诉')],
                ['lead', t('Leads', '询单')],
                ['faq', t('FAQ', '咨询')],
                ['praise', t('Praise', '正向')]
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={categoryFilter === key}
                onClick={() => setCategoryFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {data!.accounts.length > 1 && (
            <AccountCombobox
              accounts={data!.accounts}
              value={accountFilter}
              onChange={setAccountFilter}
              includeAllLabel={t('All accounts', '全部账号')}
              ariaLabel={t('Filter comments by account', '按账号筛选评论')}
            />
          )}
        </div>
        {target && (
          <div className="row">
            <button onClick={() => go('dashboard')}>{t('Back to Dashboard', '返回总览')}</button>
            <button onClick={clear}>{t('All comments', '查看全部评论')}</button>
            {loaded && !items.length && (
              <span role="alert">{t('This comment is no longer available.', '该评论已不可用。')}</span>
            )}
          </div>
        )}
        {!target && triageData.clusters.length > 0 && (
          <div className="opsFlywheelBanner">
            <div>
              <strong>
                {t(
                  `Audience Questions Flywheel · ${triageData.clusters[0].count} recurring comments`,
                  `评论反哺内容飞轮 · ${triageData.clusters[0].count} 条高频提问`
                )}
              </strong>
              <div>
                <small>{triageData.clusters[0].topic}</small>
              </div>
            </div>
            <button
              type="button"
              className="primary sm"
              onClick={() => {
                void run(async () => {
                  const top = triageData.clusters[0]
                  const active = brand()
                  const sources = await call('triage.sources', {
                    brand: active,
                    items: top.sampleComments.map(({ watchId, commentKey, body }) => ({
                      watchId,
                      commentKey,
                      body
                    }))
                  })
                  if (brand() !== active) return
                  openCampaignFromIdea({
                    title: top.topic,
                    sourceUrl: sources[0].url,
                    citations: sources,
                    brief:
                      t('Audience questions', '受众问题') +
                      '\n' +
                      sources.map((x) => '- ' + x.body + '\n  ' + x.url).join('\n')
                  })
                })
              }}
            >
              <Sparkles />
              {t('Create Campaign', '一键建企划')}
            </button>
          </div>
        )}
        {items.map(({ watch, account, platformName, postTitle, comment, triage }) => {
          const showHandle =
            !!account.handle &&
            account.handle.trim().toLowerCase() !== account.label.trim().toLowerCase()
          const catMeta = triage ? categoryLabels[triage.category] : undefined
          return (
            <div
              key={watch.id + ':' + comment.key}
              className="watch inboxCommentCard"
              ref={target ? focus : undefined}
              tabIndex={-1}
            >
              <div className="row">
                <AccountName account={{ ...account, label: comment.author || t('Unknown', '未知') }} />
                {catMeta && <span className={'opsPill ' + catMeta[2]}>{t(catMeta[0], catMeta[1])}</span>}
                {comment.posted && <small>{comment.posted}</small>}
                <span className="push" />
                <select
                  aria-label={t('Override triage category', '修改意向分类')}
                  value={triage?.category ?? ''}
                  onChange={(e) => {
                    const next = e.target.value as 'risk' | 'lead' | 'faq' | 'praise' | 'spam'
                    if (!next) return
                    void run(async () => {
                      await call('triage.override', {
                        brand: brand(),
                        watchId: watch.id,
                        commentKey: comment.key,
                        category: next
                      })
                      await reload()
                    })
                  }}
                >
                  <option value="">{t('Tag…', '分类…')}</option>
                  <option value="risk">{t('Risk', '客诉')}</option>
                  <option value="lead">{t('Lead', '询单')}</option>
                  <option value="faq">{t('FAQ', '咨询')}</option>
                  <option value="praise">{t('Praise', '正向')}</option>
                  <option value="spam">{t('Spam', '低质')}</option>
                </select>
                {!comment.seen && (
                  <button
                    className="sm ghost"
                    onClick={() =>
                      run(async () => {
                        await call('comment.seen', {
                          brand: brand(),
                          id: watch.id,
                          key: comment.key
                        })
                        await reload()
                      })
                    }
                  >
                    <Check />
                    {t('Mark read', '标为已读')}
                  </button>
                )}
                {accountAutomated(account) && (
                  <button
                    className="sm"
                    onClick={() => {
                      setReplyTarget({
                        watchId: watch.id,
                        account,
                        url: watch.url,
                        commentKey: comment.key,
                        author: comment.author,
                        body: comment.body,
                        engine: watch.engine
                      })
                    }}
                  >
                    <DS />
                    {t('Reply via DSphere…', '通过 DSphere 回复…')}
                  </button>
                )}
              </div>
              <p className="commentBody" dir="auto">
                {comment.body}
              </p>
              <div className="inboxCommentMeta">
                <span className="inboxAccountBadge" aria-label={`${platformName} · ${account.label}`}>
                  <AccountName account={account} />
                  {showHandle && (
                    <small className="inboxAccountHandle">@{account.handle.replace(/^@/, '')}</small>
                  )}
                  <small className="inboxPlatformName">{platformName}</small>
                </span>
                <span className="inboxPostRef">
                  {postTitle && (
                    <span className="inboxPostTitle" title={postTitle}>
                      {postTitle}
                    </span>
                  )}
                  <small className="inboxPostUrl" title={watch.url}>
                    {watch.url}
                  </small>
                </span>
              </div>
            </div>
          )
        })}
        {!target && !items.length && (
          <div className="empty">
            <MessageSquare />
            <h2>
              {unreadOnly
                ? t('No unread comments', '暂无未读评论')
                : t('No saved comments yet', '暂无评论记录')}
            </h2>
            <p>
              {t(
                'New comments appear here after a monitored post syncs.',
                '已监测的作品同步后，新评论将显示在这里。'
              )}
            </p>
          </div>
        )}
        {replyTarget && (
          <CommentReply
            target={replyTarget}
            close={() => setReplyTarget(null)}
            refresh={() => void reload().catch(() => {})}
          />
        )}
      </div>
    </section>
  )
}

export function ScheduleView() {
  const { data, socialTick } = state()
  const [sched, setSched] = useState<Output<'social.scheduleAll'>>()

  const sequence = useRef(0)
  const [failed, setFailed] = useState(false)
  async function reload() {
    const token = ++sequence.current
    try {
      const next = await call('social.scheduleAll', {})
      if (sequence.current === token) {
        setSched(next)
        setFailed(false)
      }
    } catch {
      if (sequence.current === token) setFailed(true)
    }
  }

  useEffect(() => {
    void reload()
  }, [data?.active, socialTick])

  return (
    <section className="view social">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('Schedule', '调度计划')}</h1>
            <small>
              {t('All workspaces · Local time · ', '全部工作区 · 本地时间 · ') +
                Intl.DateTimeFormat().resolvedOptions().timeZone}
            </small>
          </div>
          <button onClick={() => void reload()}>
            <RefreshCw />
            {t('Refresh', '刷新')}
          </button>
          <button className="primary" onClick={() => openQueueComposer()}>
            <Plus />
            {t('Schedule post', '新建定时发布')}
          </button>
        </div>

        {failed && (
          <p role="alert">
            {t(
              'Could not refresh the schedule. The displayed information may be out of date.',
              '无法刷新计划，当前显示的信息可能已过期。'
            )}
          </p>
        )}
        {sched ? (
          <ScheduleCalendar schedule={sched} reload={reload} />
        ) : (
          !failed && <small role="status">{t('Loading schedule…', '正在加载计划…')}</small>
        )}
      </div>
    </section>
  )
}
