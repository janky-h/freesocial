import { openThread } from './thread'
import { Briefing } from './Briefing'
import { useEffect, useMemo, useState, useRef, useLayoutEffect } from 'react'
import { AlertTriangle, CalendarDays, Plus, RefreshCw, Users, Zap } from 'lucide-react'
import { useBrowserStatus, browserGuidance, browserLabel } from './browser'
import { AccountName, DS, Logo } from './Identity'
import { platforms } from '../../shared/catalog'
import { Identity } from './Social'
import type { Output } from '../../shared/api'
import { AccountGrowth } from './AccountGrowth'
import { profileMetrics } from './AccountCenter'
import { SessionBadge } from './Accounts'
import type { Account, Locale } from '../../shared/types'
import {
  brand,
  call,
  go,
  notify,
  openAccountCenter,
  openJob,
  openCampaignFromIdea,
  openQueueComposer,
  run,
  state,
  t
} from './state'
import { buildProfileSummary, platformDisplayName, type ProfileTotalsSummary } from './dashboardMetrics'
import './operations.css'

function formatClock(now: Date, locale: Locale) {
  const month = now.getMonth() + 1
  const day = now.getDate()
  const weekday =
    locale === 'zh-CN'
      ? ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()]
      : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][now.getDay()]
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  return { date: `${month}/${day} ${weekday}`, time: `${hh}:${mm}` }
}

function PlatformMark({ platform, color }: { platform: string; color: string }) {
  const entry = platforms.find((p) => p.id === platform)
  if (!entry) return <i style={{ background: color }} />
  return <Logo mark={{ color: entry.logo.color, paths: [entry.logo.path] }} />
}

function PlatformBreakdownChart({ summary, locale }: { summary: ProfileTotalsSummary; locale: Locale }) {
  const bars = summary.bars
  const maxVal = Math.max(...bars.map((b) => b.followers ?? 0), 1)
  return (
    <div className="dashStackedWrap">
      <div className="dashStackedHead">
        <span className="dashSubTitle">
          {t('Followers by platform (Account Center sync)', '各平台粉丝分布（账号中心实采）')}
        </span>
      </div>
      <div
        className="dashBreakdownChart"
        role="img"
        aria-label={t('Platform followers summary chart', '各平台粉丝汇总图表')}
      >
        {bars.map((b) => {
          const val = b.followers
          const pct = val !== null && val > 0 ? Math.max(4, Math.round((val / maxVal) * 100)) : 0
          const share =
            val !== null && summary.totalFollowers && summary.totalFollowers > 0
              ? Number(((val / summary.totalFollowers) * 100).toFixed(1))
              : null
          return (
            <div key={b.platform} className="dashBreakdownRow">
              <span className="dashBreakdownLabel">
                <PlatformMark platform={b.platform} color={b.color} />
                <span>{platformDisplayName(b.platform, locale)}</span>
              </span>
              <div className="dashBreakdownTrack">
                {val !== null ? (
                  <span
                    className="dashBreakdownFill"
                    style={{ width: `${pct}%`, background: b.color }}
                  />
                ) : (
                  <span className="dashBreakdownEmpty" />
                )}
              </div>
              <span className="dashBreakdownVal">
                <b>{val !== null ? val.toLocaleString() : '—'}</b>
                {share !== null && <small>{share}%</small>}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function publicIdLabel(platform: string) {
  if (platform === 'douyin') return t('Douyin ID', '抖音号')
  if (platform === 'weixin-official') return t('Weixin ID', '公众号 ID')
  if (platform === 'xiaohongshu') return t('RedNote ID', '小红书号')
  return t('Public ID', '公开 ID')
}

function PlatformAccountCard({
  account,
  unreadComments,
  profile,
  locale
}: {
  account: Account
  unreadComments: number
  profile?: Output<'account.profileRefresh'>
  locale: Locale
}) {
  const details = profile?.details
  const name = details?.name
  const publicId = details?.publicId
  const showId = !!publicId && publicId !== account.label && publicId !== name
  const readAt = profile ? new Date(profile.observedAt) : null
  const sessionWarn =
    account.sessionStatus === 'signed-out' ||
    account.sessionStatus === 'mismatch' ||
    account.sessionStatus === 'offline'

  return (
    <button
      type="button"
      className="dashAccountCard"
      title={t('Open Account Center', '打开账号中心')}
      onClick={() => openAccountCenter(account.id)}
    >
      <div className="dashAccountHead">
        <span className="dashProfileIdentity">
          <AccountName account={account} />
          {name && name !== account.label && (
            <small title={name}>
              {t('Nickname', '昵称')} · <bdi>{name}</bdi>
            </small>
          )}
          {showId && (
            <small title={publicId}>
              {publicIdLabel(account.platform)} · <bdi>{publicId}</bdi>
            </small>
          )}
        </span>
        <SessionBadge status={account.sessionStatus} />
      </div>

      {/* 2x2 Account Summary Fields: Followers, Following, Likes received, Posts */}
      <div className="dashCardMetrics">
        {profileMetrics(details).map(([label, value]) => (
          <div key={label} className="dashCardMetricCell">
            <small>{label}</small>
            <strong>{value ?? '—'}</strong>
          </div>
        ))}
      </div>

      <div className="dashAccountCardFoot">
        {readAt ? (
          <span className="dashCardMeta">
            <small>{t('Last read', '读取时间')}</small>
            <time dateTime={readAt.toISOString()} title={readAt.toLocaleString(locale)}>
              {readAt.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}
            </time>
          </span>
        ) : sessionWarn ? (
          <span className="dashDeltaPill warn">{t('Sign-in needed', '需登录验证')}</span>
        ) : (
          <span className="dashDeltaPill muted">
            {account.instance
              ? t('Not synced yet', '未同步资料')
              : t('Local · unbound', '本地账号 · 未绑定')}
          </span>
        )}
        {unreadComments > 0 && (
          <span className="dashDeltaPill warn">
            {unreadComments} {t('unread', '未读')}
          </span>
        )}
      </div>
    </button>
  )
}

let returnPoint: { brand: string; id: string; top: number } | undefined
function attentionDetail(item: Output<'analytics.overview'>['needsYou'][number]) {
  if (item.target.type === 'comment') return item.detail
  if (item.target.type === 'account')
    return t(
      'Profile sync paused. Review the account in Account Center.',
      '资料同步已暂停，请到账号中心核对账号。'
    )
  if (item.target.state === 'uncertain')
    return t('Verify the result before retrying.', '请先核实结果，再决定是否重试。')
  if (item.target.state === 'needs_user')
    return t('Check sign-in in DSphere Browser.', '请在 DSphere 浏览器中核对登录状态。')
  return t('Check the account or engine before sending.', '发送前请检查账号或引擎。')
}
export function Dashboard() {
  const view = useRef<HTMLElement>(null)
  const { data, activeJobs, socialTick } = state()
  const browser = useBrowserStatus()
  const locale: Locale = data?.locale === 'zh-CN' ? 'zh-CN' : 'en'

  const [summary, setSummary] = useState<Output<'social.dashboard'>>({
    jobs: [],
    watches: [],
    profiles: []
  })
  const [briefing, showBriefing] = useState(false)
  const [today, setToday] = useState<Output<'analytics.overview'> | null>(null)
  useLayoutEffect(() => {
    if (!today || !returnPoint || !view.current) return
    const prior = returnPoint
    returnPoint = undefined
    if (prior.brand !== brand()) return
    view.current.scrollTop = prior.top
    const origin = Array.from(
      view.current.querySelectorAll<HTMLButtonElement>('button[data-resolve]')
    ).find((b) => b.dataset.resolve === prior.id)
    ;(origin ?? view.current).focus({ preventScroll: true })
  }, [today])
  const [nowDate, setNowDate] = useState(() => new Date())
  const [refreshing, setRefreshing] = useState(false)

  async function reload() {
    const active = brand()
    setRefreshing(true)
    try {
      const [social, ov] = await Promise.all([
        call('social.dashboard', { brand: active }),
        call('analytics.overview', { brand: active, days: 7 }).catch(() => null)
      ])
      if (brand() === active) {
        setSummary(social)
        setToday(ov)
      }
    } catch {
      if (brand() === active)
        notify(t('Could not refresh the dashboard from local data.', '无法从本地数据刷新控制台。'), true)
    } finally {
      setRefreshing(false)
    }
  }

  useEffect(() => {
    void reload()
  }, [data?.active, socialTick])

  useEffect(() => {
    const timer = window.setInterval(() => setNowDate(new Date()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const accounts = data?.accounts ?? []

  const profileSummary = useMemo(
    () => buildProfileSummary(accounts, summary.profiles),
    [accounts, summary.profiles]
  )

  const profileByAccount = useMemo(() => {
    const map = new Map<string, Output<'account.profileRefresh'>>()
    for (const entry of summary.profiles) {
      const acc = accounts.find((a) => a.id === entry.accountId)
      if (acc && !acc.pending && acc.instance) map.set(entry.accountId, entry.profile)
    }
    return map
  }, [accounts, summary.profiles])

  const heroTotal = profileSummary.totalFollowers
  const distributionSlices = profileSummary.bars.map(({ platform, color, followers }) => ({
    platform,
    color,
    value: followers,
    sharePct:
      followers !== null && heroTotal !== null && heroTotal > 0
        ? Number(((followers / heroTotal) * 100).toFixed(1))
        : null
  }))
  const unreadByAccount = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { kind, account, comments } of summary.watches) {
      if (kind !== 'post') continue
      const unread = comments.filter((comment) => !comment.seen).length
      counts.set(account, (counts.get(account) ?? 0) + unread)
    }
    return counts
  }, [summary.watches])

  const browserOnline = !!browser?.instances.length
  const guidance = browserGuidance(browser)
  const installedOffline = !browserOnline && !guidance && browser?.installation === 'detected'
  const binding = data?.automationBinding ?? null
  const signedInCount = accounts.filter((a) => a.sessionStatus === 'signed-in').length
  const verifiedAny = accounts.some((a) => a.sessionStatus && a.sessionStatus !== 'unchecked')
  const unreadTotal = accounts.reduce((sum, account) => sum + (unreadByAccount.get(account.id) ?? 0), 0)
  const attentionJobCount = summary.jobs.filter((j) =>
    ['needs_user', 'uncertain', 'blocked'].includes(j.state)
  ).length

  const clock = formatClock(nowDate, locale)

  return (
    <section className="view dashView" ref={view} tabIndex={-1}>
      <div className="dashViewInner">
        {/* Top status strip */}
        <div className="dashTopBar">
          <div className="dashTitleBlock">
            <h1>{t('Operations Dashboard', '社交账号总览')}</h1>
            <small className="dashSubtitle">
              {t('Account status and growth', '各平台账号状态与增长趋势')}
            </small>
          </div>

          <div className="dashStatusStrip">
            <button
              type="button"
              className={'dashSysPill ' + (data?.trayMode ? 'ok' : 'muted')}
              onClick={() => go('settings')}
              title={t('Open Settings', '打开设置')}
            >
              <span className={'dot ' + (data?.trayMode ? 'online' : '')} />
              {data?.trayMode ? t('Tray on', '托盘模式已开启') : t('Tray off', '托盘模式已关闭')}
            </button>

            <button
              type="button"
              className={'dashSysPill ' + (binding ? 'ok' : 'warn')}
              onClick={() => go('browser')}
            >
              {binding ? (
                <>
                  <span className={'dot ' + (binding.status === 'error' ? 'warn' : 'online')} />
                  <Identity id={binding.engine} />
                </>
              ) : (
                <>
                  <span className="dot warn" />
                  {t('Bind Local Agent', '绑定本地智能体')}
                </>
              )}
            </button>

            <button
              type="button"
              className={'dashSysPill ' + (browserOnline ? 'ok' : guidance ? 'warn' : 'danger')}
              title={guidance || undefined}
              onClick={() => {
                if (installedOffline) {
                  void run(async () => {
                    const status = await call('browser.launch', {})
                    state.setState({ browser: status })
                    notify(
                      status.instances.length
                        ? t('DSphere Browser connected', 'DSphere 浏览器已连接')
                        : browserGuidance(status) ||
                            t('Launch requested · waiting for extension', '已请求启动 · 等待浏览器连接')
                    )
                  })
                } else {
                  go('browser')
                }
              }}
            >
              <DS />
              <span className={'dot ' + (browserOnline ? 'online' : guidance ? 'warn' : 'danger')} />
              {browserOnline
                ? t('DSphere connected', '专用浏览器 已连接')
                : installedOffline
                  ? t('Launch DSphere', '专用浏览器 没开')
                  : browserLabel(browser)}
            </button>

            <button
              type="button"
              className={'dashSysPill ' + (signedInCount > 0 ? 'ok' : 'warn')}
              onClick={() => go('accounts')}
            >
              <span className={'dot ' + (signedInCount > 0 ? 'online' : 'warn')} />
              {accounts.length === 0
                ? t('No accounts', '暂无账号')
                : verifiedAny
                  ? t(
                      `${signedInCount}/${accounts.length} signed in`,
                      `平台登录 ${signedInCount}/${accounts.length}`
                    )
                  : t('Logins unchecked', '平台登录 还没检')}
            </button>

            <div className="dashClock" aria-label={t('Current local time', '当前本地时间')}>
              <span className="dashClockDate">{clock.date}</span>
              <strong className="dashClockTime">{clock.time}</strong>
            </div>

            <button
              type="button"
              className="sm"
              disabled={refreshing}
              onClick={() => void reload()}
              aria-label={t('Refresh dashboard', '刷新数据')}
            >
              <RefreshCw className={refreshing ? 'spin' : ''} />
            </button>
            <button type="button" className="sm" onClick={() => showBriefing(true)}>
              <Zap />
              {t('Morning briefing', '早间简报')}
            </button>
            <button
              type="button"
              className="sm"
              onClick={() => openCampaignFromIdea({ title: '', brief: '' })}
            >
              <Plus />
              {t('New Campaign', '新建企划')}
            </button>
            <button type="button" className="primary sm" onClick={() => openQueueComposer()}>
              <Plus />
              {t('Queue post', '新建发布')}
            </button>
          </div>
        </div>

        {briefing && <Briefing key={data?.active} close={() => showBriefing(false)} />}
        {/* Today Command Center: Needs You + Due Today (SQLite-backed) */}
        {today && (today.needsYou.length > 0 || today.dueToday.length > 0) && (
          <div className="opsMainSide">
            <article className="opsCard">
              <div className="opsCardHead">
                <h2>
                  <AlertTriangle />
                  {t('Needs You', '需要您处理')}
                  <span className={'opsPill ' + (today.needsYou.length > 0 ? 'danger' : '')}>
                    {today.needsYou.length}
                  </span>
                </h2>
                <button type="button" className="sm ghost" onClick={() => go('inbox')}>
                  {t('Open Inbox', '打开收件箱')}
                </button>
              </div>
              <div className="opsStack">
                {today.needsYou.map((item) => (
                  <div key={item.id} className={'opsRowCard ' + item.severity}>
                    <div className="opsRowBody">
                      <div className="opsRowTitle">
                        <AccountName
                          account={{
                            id: item.accountId,
                            platform: item.platform,
                            label: item.accountLabel,
                            handle: ''
                          }}
                        />
                        <span
                          className={
                            'opsPill ' +
                            (item.severity === 'critical'
                              ? 'danger'
                              : item.severity === 'warn'
                                ? 'warn'
                                : 'info')
                          }
                        >
                          {item.kind === 'risk-comment'
                            ? t('Risk comment', '负面/客诉')
                            : item.kind === 'lead-comments'
                              ? t('Purchase lead', '高意向询单')
                              : item.kind === 'uncertain-delivery'
                                ? t('Unconfirmed', '结果未知')
                                : t('Needs attention', '需处理')}
                        </span>
                      </div>
                      <span className="opsRowDesc" title={attentionDetail(item)}>
                        {item.target.type === 'comment' ? (
                          <AccountName
                            account={{
                              id: item.accountId,
                              platform: item.platform,
                              label: item.title,
                              handle: ''
                            }}
                          />
                        ) : item.target.type === 'delivery' && item.title !== item.accountLabel ? (
                          item.title
                        ) : null}
                        {item.target.type === 'comment' ||
                        (item.target.type === 'delivery' && item.title !== item.accountLabel)
                          ? ' · '
                          : ''}
                        {attentionDetail(item)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="sm"
                      data-resolve={item.id}
                      onClick={() => {
                        if (item.brand !== brand()) return
                        returnPoint = {
                          brand: item.brand,
                          id: item.id,
                          top: view.current?.scrollTop ?? 0
                        }
                        if (item.target.type === 'account') openAccountCenter(item.target.id)
                        else if (item.target.type === 'delivery') openJob(item.target.id)
                        else openThread(item.brand, item.accountId, item.target.watch, item.target.key)
                      }}
                    >
                      {t('Resolve', '去处理')}
                    </button>
                  </div>
                ))}
                {!today.needsYou.length && (
                  <small>
                    {t('All clear — no urgent blocks or risk comments.', '暂无阻塞任务或高危评论。')}
                  </small>
                )}
              </div>
            </article>

            <article className="opsCard">
              <div className="opsCardHead">
                <h2>
                  <CalendarDays />
                  {t('Due Today', '今日待发日程')}
                  <span className="opsPill">{today.dueToday.length}</span>
                </h2>
                <button type="button" className="sm ghost" onClick={() => go('schedule')}>
                  {t('Schedule', '日历')}
                </button>
              </div>
              <div className="opsStack">
                {today.dueToday.map((item) => (
                  <div key={item.id} className="opsRowCard">
                    <small style={{ fontWeight: 600 }}>
                      {new Date(item.due).toLocaleTimeString(locale, {
                        hour: '2-digit',
                        minute: '2-digit',
                        hourCycle: 'h23'
                      })}
                    </small>
                    <div className="opsRowBody">
                      <div className="opsRowTitle">
                        <AccountName
                          account={{
                            id: item.accountId,
                            platform: item.platform,
                            label: item.accountLabel,
                            handle: ''
                          }}
                        />
                        <span className="opsPill">{item.mode}</span>
                      </div>
                      <span className="opsRowDesc">{item.title || item.state}</span>
                    </div>
                    {item.engine && <Identity id={item.engine} />}
                  </div>
                ))}
                {!today.dueToday.length && (
                  <small>{t('No scheduled deliveries due today.', '今日暂无排期发布任务。')}</small>
                )}
              </div>
            </article>
          </div>
        )}

        {/* Tier 1: Full-width Top-Level Summary Chart Card */}
        <article className="dashCard dashAudienceCard">
          <div className="dashCardHead">
            <div className="dashAudienceHeadLeft">
              <h2>{t('Account overview', '账号概览')}</h2>
              <small>
                {t(
                  `${accounts.length} accounts across ${profileSummary.bars.length} platforms · ${profileSummary.syncedAccounts} synced · Database`,
                  `${profileSummary.bars.length} 个平台 · ${accounts.length} 个账号 · 已同步 ${profileSummary.syncedAccounts} 个 · 数据库`
                )}
              </small>
            </div>
            <div className="dashQuickMetrics">
              <button type="button" className="dashMiniStat" onClick={() => go('inbox')}>
                <small>{t('Unread', '未读评论')}</small>
                <b>{unreadTotal}</b>
              </button>
              <button type="button" className="dashMiniStat" onClick={() => go('queue')}>
                <small>{t('Active / Attention', '运行中 / 待处理')}</small>
                <b>
                  {activeJobs.length} / {attentionJobCount}
                </b>
              </button>
            </div>
          </div>

          <div className="dashHeroStatRow">
            <strong className="dashHeroStat">
              {heroTotal !== null ? heroTotal.toLocaleString() : '—'}
            </strong>
            <div className="dashHeroDeltas">
              {profileSummary.syncedAccounts > 0 ? (
                <>
                  <span className="dashDeltaPill up">{t('Total followers', '全平台粉丝')}</span>
                  {profileSummary.totalLikes !== null && (
                    <span className="dashDeltaPill muted">
                      {t('Likes received', '获赞')} {profileSummary.totalLikes.toLocaleString()}
                    </span>
                  )}
                  {profileSummary.totalPosts !== null && (
                    <span className="dashDeltaPill muted">
                      {t('Posts', '作品')} {profileSummary.totalPosts.toLocaleString()}
                    </span>
                  )}
                </>
              ) : (
                <span className="dashDeltaPill muted">
                  {t('Awaiting first profile sync', '等待首次同步账号资料')}
                </span>
              )}
            </div>
          </div>

          {/* Horizontal Multi-Platform Share Bar */}
          {heroTotal !== null && heroTotal > 0 && (
            <>
              <div className="dashDistBar" aria-hidden>
                {distributionSlices.map(
                  (s) =>
                    s.value !== null &&
                    s.value > 0 && (
                      <span key={s.platform} style={{ flex: s.value, background: s.color }} />
                    )
                )}
              </div>

              <div className="dashDistLegend">
                {distributionSlices.slice(0, 10).map((s) => (
                  <span key={s.platform} className="dashDistItem">
                    <PlatformMark platform={s.platform} color={s.color} />
                    <span className="dashDistName">{platformDisplayName(s.platform, locale)}</span>
                    <b>{s.value !== null ? s.value.toLocaleString() : '—'}</b>
                    {s.sharePct !== null && <small>{s.sharePct}%</small>}
                  </span>
                ))}
              </div>
            </>
          )}

          {heroTotal !== null && <PlatformBreakdownChart summary={profileSummary} locale={locale} />}

          <small className="dashCardFootNote">
            {t(
              'Account totals use the latest confirmed profile for each account. Missing values appear as —.',
              '账号汇总采用各账号最近一次已确认的同步资料。缺失值显示为 —。'
            )}
          </small>
        </article>

        {accounts.length > 0 && (
          <AccountGrowth
            accounts={accounts}
            profiles={summary.profiles}
            today={nowDate}
            locale={locale}
          />
        )}

        {/* Tier 2: Per-Account Cards with Followers / Following / Likes received / Posts */}
        <div className="dashAccountSection">
          {accounts.length > 0 ? (
            <div className="dashAccountGrid">
              {accounts.map((account) => (
                <PlatformAccountCard
                  key={account.id}
                  account={account}
                  unreadComments={unreadByAccount.get(account.id) ?? 0}
                  profile={profileByAccount.get(account.id)}
                  locale={locale}
                />
              ))}
            </div>
          ) : (
            <div className="dashCard dashAccountsEmpty">
              <Users className="dashEmptyIcon" />
              <div className="push">
                <h3>{t('No social accounts connected yet', '尚未连接任何社交平台账号')}</h3>
                <small>
                  {t(
                    'Add accounts manually or sync from DSphere Work Portal to track each account in its own card here.',
                    '手动添加或从 DSphere 工作门户同步账号后，这里将为每个社交账号展示独立的状态与数据卡片。'
                  )}
                </small>
              </div>
              <button type="button" className="primary sm" onClick={() => go('accounts')}>
                <Plus />
                {t('Manage accounts', '管理社交账号')}
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
