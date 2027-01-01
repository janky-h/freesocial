import { useBrowserStatus, browserLabel } from './browser'
import { agentFor, canUseAgent } from '../../shared/agents'
import { ConfirmDialog, Drawer } from './Drawer'
import { channelFor, postExamples } from '../../shared/channels'
import { readRoutes } from '../../shared/sources'
import { useEffect, useState } from 'react'
import {
  Clock,
  Plus,
  RefreshCw,
  Send,
  Pause,
  Check,
  Copy,
  ArrowRight,
  Play,
  MessageSquare,
  Radar,
  Bell,
  AlertTriangle,
  Trash2,
  TrendingUp,
  Users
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
  refresh
} from './state'
import { AccountName, DS, ProfileName, Tool } from './Identity'
import { AccountCombobox, EngineCombobox } from './Combobox'
import { AutomationBindingPanel } from './Setup'
import type { Account } from '../../shared/types'

export const accountAutomated = (a: Account) =>
  !!a.instance &&
  !a.pending &&
  ((!!channelFor(a.platform) && !channelFor(a.platform)?.manual) ||
    a.platform === 'bluesky' ||
    (a.platform === 'mastodon' && a.handle.toLowerCase().endsWith('@mastodon.social')))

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
    [url, change] = useState(existing?.url || ''),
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
      return (
        route(a) + (ch?.profile || readRoutes[a.platform]?.profile || '/') + a.handle.replace(/^@/, '')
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
              ? t('Discover account posts', '自动发现账号已发内容')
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
                select(nextId)
                sample('')
                const next = accounts.find((a) => a.id === nextId)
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
                  readOnly={!!existing || (!!channel && kind === 'trend')}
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
                  'Read-only DSphere collection persisted in SQLite. Runs automatically in background scheduler when recurring.',
                  '通过 DSphere 只读采集并持久化至 SQLite。开启定时后由后台调度器自动执行。'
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

function WatchCard({ w, reload }: { w: Summary['watches'][number]; reload: () => Promise<void> }) {
  const { data } = state()
  const a = data!.accounts.find((a) => a.id === w.account)
  const [sample, setSample] = useState(0),
    [editing, editWatch] = useState(false)
  const last = w.history[sample] || w.history[0],
    previous = w.history[sample + 1]
  const metrics: Record<string, string> = {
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
        {w.kind === 'account' && <span className="pill ok">{t('Account feed', '账号列表发现')}</span>}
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
                <th>{w.kind === 'account' ? t('Discovered post', '发现的内容') : t('Topic', '话题')}</th>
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
                'DSphere Browser scraping · Persistent local SQLite history & alerts',
                'DSphere 浏览器采集 · 本机 SQLite 历史趋势与阈值提醒'
              )}
            </small>
          </div>
          {!trend && (
            <button onClick={() => setOpenKind('account')}>
              <Radar />
              {t('Discover account posts', '发现账号内容')}
            </button>
          )}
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
                    'Discover recent posts from an account automatically, monitor a specific permalink, or publish through Publish Queue.',
                    '自动发现账号已发布内容、添加单个链接监测，或在“发布队列”发布后自动加入监测。'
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

export function Inbox() {
  const { data, socialTick, profile } = state()
  const [summary, update] = useState<Summary>({ jobs: [], watches: [] })
  const [unreadOnly, setUnreadOnly] = useState(true)
  const [replyTarget, setReplyTarget] = useState<{
    watchId: string
    account: Account
    url: string
    commentKey: string
    author: string
    body: string
  } | null>(null)
  const [replyText, setReplyText] = useState('')
  const [engine, setEngine] = useState(profile || data?.automationBinding?.engine || '')
  const [permitted, setPermitted] = useState(false)
  const readyEngine = useEngineReady(engine)

  async function reload() {
    const active = brand()
    const list = await call('social.list', { brand: active })
    if (brand() === active) update(list)
  }

  useEffect(() => {
    void reload().catch(() => {})
  }, [data?.active, socialTick])

  const items = summary.watches
    .filter((w) => w.kind === 'post')
    .flatMap((w) => {
      const account = data!.accounts.find((a) => a.id === w.account)
      if (!account) return []
      return w.comments
        .filter((c) => !unreadOnly || !c.seen)
        .map((c) => ({ watch: w, account, comment: c }))
    })
    .sort((a, b) => b.comment.firstSeen - a.comment.firstSeen)

  return (
    <section className="view social">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('Comments Inbox', '评论收件箱')}</h1>
            <small>
              {t(
                'Deduplicated comments collected by DSphere monitors · Replies require explicit approval',
                '汇总所有监测项去重后的评论 · 回复需经人工审核并由 DSphere 发送'
              )}
            </small>
          </div>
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
                await call('comment.seenAll', { brand: brand() })
                await reload()
                notify(t('All comments marked read', '已全部标为已读'))
              })
            }
          >
            <Check />
            {t('Mark all read', '全部标为已读')}
          </button>
        </div>
        {items.map(({ watch, account, comment }) => (
          <div key={watch.id + ':' + comment.key} className="watch">
            <div className="row">
              <AccountName account={{ ...account, label: comment.author || t('Unknown', '未知') }} />
              <small>{comment.posted}</small>
              <span className="push" />
              {!comment.seen && (
                <button
                  className="sm ghost"
                  onClick={() =>
                    run(async () => {
                      await call('comment.seen', { brand: brand(), id: watch.id, key: comment.key })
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
                      body: comment.body
                    })
                    setReplyText('')
                    setPermitted(false)
                  }}
                >
                  <Send />
                  {t('Reply via DSphere…', '通过 DSphere 回复…')}
                </button>
              )}
            </div>
            <p className="commentBody">{comment.body}</p>
            <small>{watch.url}</small>
          </div>
        ))}
        {!items.length && (
          <div className="empty">
            <MessageSquare />
            <h2>
              {unreadOnly
                ? t('No unread comments', '暂无未读评论')
                : t('No saved comments yet', '暂无评论记录')}
            </h2>
            <p>
              {t(
                'Refresh a post monitor in Monitors to pull new comments into SQLite.',
                '在“内容监测”中刷新已发布内容即可拉取评论到收件箱。'
              )}
            </p>
          </div>
        )}
        {replyTarget && (
          <Drawer
            title={t('Approve reply via DSphere', '审核 DSphere 评论回复')}
            close={() => setReplyTarget(null)}
          >
            <div className="form">
              <AccountName account={replyTarget.account} />
              <small>{replyTarget.url}</small>
              <div className="info">
                <b>{replyTarget.author}</b>
                <p>{replyTarget.body}</p>
              </div>
              <label>
                {t('Reply text', '回复内容')}
                <textarea
                  rows={4}
                  maxLength={1000}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                />
              </label>
              <b>{t('Publishing engine', '执行引擎')}</b>
              <Engines id={engine} pick={setEngine} />
              <Permit value={permitted} onChange={setPermitted} />
              <button
                className="primary"
                disabled={!replyText.trim() || !readyEngine || !permitted}
                onClick={() =>
                  runBackground(async () => {
                    const target = replyTarget
                    setReplyTarget(null)
                    await call('comment.reply', {
                      brand: brand(),
                      id: target.watchId,
                      commentKey: target.commentKey,
                      engine,
                      text: replyText,
                      permitted: true
                    })
                    await reload()
                    notify(t('Reply sent via DSphere', '已通过 DSphere 发送回复'))
                  })
                }
              >
                <Send />
                {t('Approve & send reply…', '批准并发送回复…')}
              </button>
            </div>
          </Drawer>
        )}
      </div>
    </section>
  )
}

export function ScheduleView() {
  const { data, socialTick } = state()
  const [sched, setSched] = useState<Output<'social.scheduleAll'>>()

  async function reload() {
    setSched(await call('social.scheduleAll', {}))
  }

  useEffect(() => {
    void reload().catch(() => {})
  }, [data?.active, socialTick])

  const trayOn = !!data?.trayMode

  return (
    <section className="view social">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('Schedule', '调度计划')}</h1>
            <small>
              {t('All-brand main-process scheduler · ', '跨品牌主进程后台调度 · ') +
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

        <div className="card">
          <div className="row">
            <div className="push">
              <h3>{t('Background System Tray Mode', '系统托盘后台运行模式')}</h3>
              <small>
                {t(
                  'When enabled, closing the window minimizes FreeSocial to the system tray so scheduled DSphere posts and hourly monitors keep running automatically.',
                  '开启后，关闭窗口会将 FreeSocial 最小化到系统托盘，定时发布和自动监测会在后台持续运行。'
                )}
              </small>
            </div>
            <button
              className="switchControl"
              aria-pressed={trayOn}
              onClick={() =>
                run(async () => {
                  await call('workspace.tray', { enabled: !trayOn })
                  await refresh()
                  notify(
                    !trayOn
                      ? t('System tray background mode enabled', '已开启系统托盘后台运行模式')
                      : t('System tray mode disabled', '已关闭系统托盘模式')
                  )
                })
              }
            >
              <span>
                {trayOn
                  ? t('Tray mode: ON', '托盘模式：已开启')
                  : t('Tray mode: OFF', '托盘模式：已关闭')}
              </span>
              <span aria-hidden className={'switchTrack' + (trayOn ? ' on' : '')}>
                <span className="switchThumb" />
              </span>
            </button>
          </div>
        </div>

        <div className="sectionHeader">
          <h3>
            {t('Scheduled & pending deliveries (all workspaces)', '待执行发布任务（全部工作区）')} (
            {sched?.deliveries.length ?? 0})
          </h3>
        </div>
        {sched?.deliveries.length ? (
          <div className="listCard">
            {sched.deliveries.map((d) => (
              <div key={d.id} className="listItem">
                <AccountName
                  account={{
                    id: d.account,
                    platform: d.platform,
                    label: d.accountLabel,
                    handle: d.handle
                  }}
                />
                <span className="pill muted">{d.brandName}</span>
                <span className="pill muted">
                  {d.mode === 'draft' ? t('Draft', '草稿') : t('Public', '公开')}
                </span>
                <small>{date(d.due)}</small>
                <span className="pill muted">{d.state}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">
            <p>{t('No scheduled deliveries.', '暂无定时发布任务。')}</p>
          </div>
        )}

        <div className="sectionHeader">
          <h3>
            {t('Recurring monitors (all workspaces)', '定时监测任务（全部工作区）')} (
            {sched?.watches.length ?? 0})
          </h3>
        </div>
        {sched?.watches.length ? (
          <div className="listCard">
            {sched.watches.map((w) => (
              <div key={w.id} className="listItem">
                <AccountName
                  account={{
                    id: w.account,
                    platform: w.platform,
                    label: w.accountLabel,
                    handle: w.handle
                  }}
                />
                <span className="pill muted">{w.brandName}</span>
                <small>
                  {w.kind} · {t(`Every ${w.interval}h`, `每 ${w.interval} 小时`)}
                  {w.due ? ' · ' + date(w.due) : ''}
                </small>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">
            <p>{t('No recurring monitors enabled.', '暂无开启定时的监测项。')}</p>
          </div>
        )}
      </div>
    </section>
  )
}

export function Dashboard() {
  const { data, activeJobs, socialTick } = state()
  const browser = useBrowserStatus()
  const [summary, update] = useState<Summary>({ jobs: [], watches: [] })

  async function reload() {
    const active = brand()
    const list = await call('social.list', { brand: active })
    if (brand() === active) update(list)
  }

  useEffect(() => {
    void reload().catch(() => {})
  }, [data?.active, socialTick])

  const attentionJobs = summary.jobs.filter((j) =>
    ['needs_user', 'uncertain', 'blocked'].includes(j.state)
  )
  const attentionWatches = summary.watches.filter((w) => {
    const unread = w.comments.filter((c) => !c.seen).length
    const alertKey = w.alert_metric || 'likes'
    const alert = !!w.threshold && (w.history[0]?.metrics?.[alertKey] ?? -1) >= w.threshold
    return unread > 0 || alert || !!w.error
  })
  const scheduledJobs = summary.jobs.filter((j) => j.state === 'scheduled')
  const unreadTotal = summary.watches.reduce(
    (sum, w) => sum + w.comments.filter((c) => !c.seen).length,
    0
  )
  const readyAccounts = (data?.accounts || []).filter((a) => accountAutomated(a)).length
  const online = !!browser?.instances.length
  const installedOffline = !online && browser?.installation === 'detected'

  return (
    <section className="view social">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('Operations Dashboard', '自动化控制台')}</h1>
            <small>
              {t(
                'DSphere Browser publishing queue, monitoring health and unread engagement',
                'DSphere 浏览器发布队列、内容监测状态与未读互动'
              )}
            </small>
          </div>
          <button onClick={() => go('monitors')}>
            <Radar />
            {t('Monitors', '内容监测')}
          </button>
          <button className="primary" onClick={() => openQueueComposer()}>
            <Plus />
            {t('Queue post', '新建发布任务')}
          </button>
        </div>

        {!online && (
          <div className="card">
            <div className="row">
              <DS />
              <span className="dot warn" />
              <b>
                {t('DSphere Browser · ', 'DSphere 浏览器 · ')}
                {browserLabel(browser)}
              </b>
              <span className="push" />
              {installedOffline && (
                <button
                  className="primary sm"
                  onClick={() =>
                    run(async () => {
                      const status = await call('browser.launch', {})
                      state.setState({ browser: status })
                      notify(
                        status.instances.length
                          ? t('DSphere Browser connected', 'DSphere 浏览器已连接')
                          : t('Launch requested · waiting for extension', '已请求启动 · 等待浏览器连接')
                      )
                    })
                  }
                >
                  <Play />
                  {t('Launch DSphere Browser', '启动 DSphere 浏览器')}
                </button>
              )}
              <button className="sm" onClick={() => go('browser')}>
                {t('Browser setup', '浏览器设置')}
              </button>
            </div>
          </div>
        )}

        <AutomationBindingPanel compact />

        <div className="kpiGrid">
          <button className="kpi" onClick={() => go('queue')}>
            <small>{t('Live / Scheduled', '运行中 / 待发')}</small>
            <b>
              {activeJobs.length} / {scheduledJobs.length}
            </b>
          </button>
          <button className="kpi" onClick={() => go('monitors')}>
            <small>{t('Active monitors', '监测项')}</small>
            <b>{summary.watches.length}</b>
          </button>
          <button className="kpi" onClick={() => go('inbox')}>
            <small>{t('Unread comments', '未读评论')}</small>
            <b>{unreadTotal}</b>
          </button>
          <button className="kpi" onClick={() => go('accounts')}>
            <small>{t('DSphere-ready accounts', '就绪账号')}</small>
            <b>
              {readyAccounts} / {data?.accounts.length ?? 0}
            </b>
          </button>
        </div>

        <div className="quickGrid">
          <button className="quickCard" onClick={() => go('content')}>
            <span className="quickIcon">
              <Send />
            </span>
            <span className="quickTitle">{t('Content chat sessions', '对话内容创作')}</span>
            <small>
              {t(
                'Create content with an agent or LLM, attach reference files, and publish through DSphere.',
                '与本地智能体或大模型对话创作内容，拖拽附加文件，并通过 DSphere 批量发布。'
              )}
            </small>
          </button>
          <button className="quickCard" onClick={() => go('monitors')}>
            <span className="quickIcon">
              <Radar />
            </span>
            <span className="quickTitle">{t('Track posts & metrics', '监测已发内容数据')}</span>
            <small>
              {t(
                'Auto-discover account posts, sample reads/likes and pull comments.',
                '自动发现账号最新内容，持续采集播放/点赞与评论。'
              )}
            </small>
          </button>
          <button className="quickCard" onClick={() => go('trends')}>
            <span className="quickIcon">
              <TrendingUp />
            </span>
            <span className="quickTitle">{t('Watch platform trends', '捕捉平台热点话题')}</span>
            <small>
              {t(
                'Scrape live trending boards and turn any topic into a queued post.',
                '定时采集平台热榜，一键将热点转为发布队列任务。'
              )}
            </small>
          </button>
          <button className="quickCard" onClick={() => go('accounts')}>
            <span className="quickIcon">
              <Users />
            </span>
            <span className="quickTitle">{t('Manage DSphere accounts', '管理 DSphere 账号')}</span>
            <small>
              {t(
                'Bind local DSphere Browser sessions or sync from Work Portal.',
                '直接绑定本机 DSphere 浏览器会话或同步工作门户账号。'
              )}
            </small>
          </button>
        </div>

        <div className="sectionHeader">
          <h3>{t('Needs attention', '需要处理')}</h3>
        </div>
        {attentionJobs.length > 0 || attentionWatches.length > 0 ? (
          <div className="listCard">
            {attentionJobs.map((j) => {
              const a = data!.accounts.find((x) => x.id === j.account)
              return (
                <div className="listItem" key={j.id}>
                  {a && <AccountName account={a} />}
                  <span className="alert">
                    <AlertTriangle />{' '}
                    {j.state === 'needs_user'
                      ? t('Sign-in required in DSphere Browser', '需要在 DSphere 浏览器中登录验证')
                      : j.state === 'uncertain'
                        ? t('Unconfirmed publish · verify URL', '发布结果未知 · 需核实网址')
                        : t('Blocked before submission', '提交前已阻止')}
                  </span>
                  <button className="sm" onClick={() => go('queue')}>
                    {t('Resolve', '去处理')}
                    <ArrowRight />
                  </button>
                </div>
              )
            })}
            {attentionWatches.map((w) => {
              const unread = w.comments.filter((c) => !c.seen).length
              const alertKey = w.alert_metric || 'likes'
              const alert = !!w.threshold && (w.history[0]?.metrics?.[alertKey] ?? -1) >= w.threshold
              const a = data!.accounts.find((x) => x.id === w.account)
              return (
                <div className="listItem" key={w.id}>
                  {a && <AccountName account={a} />}
                  <small>
                    {w.error
                      ? t('Refresh paused', '刷新已暂停')
                      : alert
                        ? t('Threshold reached', '已达到提醒阈值')
                        : t('New comments', '新评论')}
                    {unread ? ' · ' + unread : ''}
                  </small>
                  <button
                    className="sm"
                    onClick={() =>
                      go(unread && !w.error ? 'inbox' : w.kind === 'trend' ? 'trends' : 'monitors')
                    }
                  >
                    {t('Inspect', '查看')}
                    <ArrowRight />
                  </button>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="empty">
            <p>
              {t(
                'All clear. Queue a batch post or add a DSphere monitor to start automating.',
                '当前无异常待办。新建发布任务或添加监测项即可开始自动化运行。'
              )}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}
