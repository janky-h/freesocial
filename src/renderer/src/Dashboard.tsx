import { useEffect, useId, useMemo, useState } from 'react'
import { Play, Plus, Radar, RefreshCw, Users } from 'lucide-react'
import { useBrowserStatus, browserLabel } from './browser'
import { AccountName, DS, Logo } from './Identity'
import { platforms } from '../../shared/catalog'
import { Identity } from './Social'
import type { Output } from '../../shared/api'
import { AccountGrowth } from './AccountGrowth'
import { profileMetrics } from './AccountCenter'
import { SessionBadge } from './Accounts'
import type { Account, Locale } from '../../shared/types'
import { brand, call, go, notify, openAccountCenter, openQueueComposer, run, state, t } from './state'
import {
  buildAccountCards,
  buildAudienceSeries,
  buildProfileSummary,
  platformDisplayName,
  type AccountCardData,
  type AudienceSeries,
  type ProfileTotalsSummary
} from './dashboardMetrics'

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

function formatDelta(val: number) {
  return val >= 0 ? `+${val.toLocaleString()}` : val.toLocaleString()
}

function formatAxisNum(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 10_000) return `${Math.round(n / 1000)}k`
  return n.toLocaleString()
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
        <small className="dashChartHint">
          {t(
            'Daily stacked curve plots automatically once 2+ days of monitor history are collected.',
            '采集满 2 天监测历史后将自动切换为 30 天堆叠走势图。'
          )}
        </small>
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

function StackedAreaChart({ audience, locale }: { audience: AudienceSeries; locale: Locale }) {
  const uid = useId().replace(/:/g, '')
  const days = audience.stackedDays
  const layers = audience.stackedPlatforms
  const hasChart = days.length >= 2 && layers.length >= 1

  const w = 840
  const h = 192
  const padLeft = 44
  const padRight = 54
  const padTop = 24
  const padBottom = 24
  const innerW = w - padLeft - padRight
  const innerH = h - padTop - padBottom

  const maxTotal = hasChart ? Math.max(...days.map((d) => d.total), 1) : 100
  const niceMax = Math.ceil((maxTotal * 1.15) / 10) * 10 || 100
  const midVal = Math.round(niceMax / 2)

  const xAt = (idx: number) =>
    days.length <= 1 ? padLeft : padLeft + (idx / (days.length - 1)) * innerW
  const yAt = (val: number) => padTop + innerH - (val / niceMax) * innerH

  const polygons = useMemo(() => {
    if (!hasChart) return []
    const prevTop = new Array<number>(days.length).fill(0)
    return layers.map((layer) => {
      const nextTop = days.map((d, i) => prevTop[i] + (d.byPlatform[layer.platform] ?? 0))
      const topCoords = nextTop.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`)
      const bottomCoords = prevTop.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).reverse()
      for (let i = 0; i < days.length; i++) prevTop[i] = nextTop[i]
      return {
        platform: layer.platform,
        color: layer.color,
        points: [...topCoords, ...bottomCoords].join(' ')
      }
    })
  }, [hasChart, days, layers, niceMax])

  const totalLineCoords = hasChart
    ? days.map((d, i) => ({ x: xAt(i), y: yAt(d.total), total: d.total }))
    : []
  const totalPolyline = totalLineCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ')

  const xTicks = useMemo(() => {
    if (!hasChart) return []
    const count = Math.min(7, days.length)
    const out: Array<{ idx: number; label: string }> = []
    for (let i = 0; i < count; i++) {
      const idx = Math.round((i / Math.max(1, count - 1)) * (days.length - 1))
      if (!out.some((x) => x.idx === idx)) out.push({ idx, label: days[idx].label })
    }
    return out
  }, [hasChart, days])

  const markers = useMemo(() => {
    if (!hasChart) return []
    const indexByDay = new Map(days.map((d, i) => [d.dayKey, i]))
    return audience.releaseMarkers
      .map((m) => {
        const idx = indexByDay.get(m.dayKey)
        if (idx === undefined) return null
        return { x: xAt(idx), title: m.title }
      })
      .filter((x): x is { x: number; title: string } => x !== null)
  }, [hasChart, days, audience.releaseMarkers])

  return (
    <div className="dashStackedWrap">
      <div className="dashStackedHead">
        <span className="dashSubTitle">
          {t('30-day trend (stacked by platform)', '数据走势 · 近 30 天（各平台堆叠）')}
        </span>
        {layers.length > 0 && (
          <div className="dashMiniLegend">
            {layers.slice(0, 8).map((l) => (
              <span key={l.platform} className="dashLegendDot">
                <PlatformMark platform={l.platform} color={l.color} />
                {platformDisplayName(l.platform, locale)}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="dashStackedChartBox">
        <svg
          className="dashStackedSvg"
          viewBox={`0 0 ${w} ${h}`}
          aria-label={t('30-day stacked platform trend', '近 30 天各平台堆叠走势')}
        >
          <defs>
            {layers.map((l) => (
              <linearGradient
                key={l.platform}
                id={`stack-${uid}-${l.platform}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={l.color} stopOpacity="0.56" />
                <stop offset="100%" stopColor={l.color} stopOpacity="0.18" />
              </linearGradient>
            ))}
          </defs>

          {[0, midVal, niceMax].map((tick) => {
            const y = yAt(tick)
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={w - padRight}
                  y2={y}
                  stroke="var(--dsw-alias-border-l2)"
                  strokeDasharray={tick === 0 ? undefined : '3 3'}
                />
                {hasChart && (
                  <text x={padLeft - 8} y={y + 3} textAnchor="end" className="dashAxisLabel">
                    {formatAxisNum(tick)}
                  </text>
                )}
              </g>
            )
          })}

          {markers.map((m, idx) => (
            <g key={idx}>
              <line
                x1={m.x}
                y1={padTop - 4}
                x2={m.x}
                y2={h - padBottom}
                stroke="var(--dsw-alias-border-l3)"
                strokeDasharray="2 3"
              />
              <text x={m.x} y={13} textAnchor="middle" className="dashMarkerLabel">
                {m.title}
              </text>
            </g>
          ))}

          {polygons.map((poly) => (
            <polygon
              key={poly.platform}
              points={poly.points}
              fill={`url(#stack-${uid}-${poly.platform})`}
            />
          ))}

          {hasChart && totalLineCoords.length >= 2 && (
            <>
              <polyline
                fill="none"
                stroke="var(--dsw-alias-state-success-label)"
                strokeWidth="1.5"
                strokeDasharray="2 2"
                points={totalPolyline}
              />
              {totalLineCoords.map((pt, i) => (
                <circle
                  key={i}
                  cx={pt.x}
                  cy={pt.y}
                  r="2.4"
                  fill="var(--dsw-alias-bg-layer-1)"
                  stroke="var(--dsw-alias-state-success-label)"
                  strokeWidth="1.4"
                />
              ))}
              <text
                x={w - padRight + 8}
                y={totalLineCoords[totalLineCoords.length - 1].y + 4}
                className="dashTotalCallout"
              >
                {totalLineCoords[totalLineCoords.length - 1].total.toLocaleString()}
              </text>
            </>
          )}

          {xTicks.map((tk) => (
            <text key={tk.idx} x={xAt(tk.idx)} y={h - 6} textAnchor="middle" className="dashAxisLabel">
              {tk.label}
            </text>
          ))}
        </svg>

        {!hasChart && (
          <div className="dashStackedEmptyOverlay">
            <small>
              {t(
                'Sync accounts or run DSphere monitors across 2+ days to plot the stacked platform trend.',
                '同步账号资料或通过 DSphere 浏览器监测满 2 天后自动绘制平台汇总图表。'
              )}
            </small>
            <button type="button" className="sm" onClick={() => go('monitors')}>
              <Radar />
              {t('Open monitors', '前往内容监测')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function AccountSparkline({ values, color }: { values: number[]; color: string }) {
  const gradId = useId().replace(/:/g, '')
  const w = 160
  const h = 48
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const padX = 2
  const padTop = 6
  const padBot = 4
  const coords = values.map((v, i) => {
    const x = padX + (i / (values.length - 1)) * (w - padX * 2)
    const y = h - padBot - ((v - min) / span) * (h - padTop - padBot)
    return { x, y }
  })
  const line = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ')
  const area = `${padX},${h} ${line} ${(w - padX).toFixed(1)},${h}`
  return (
    <svg
      className="dashSparkSvg dashSparkCompact"
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      aria-label={t('Account metric trend', '账号指标走势')}
    >
      <defs>
        <linearGradient id={`spark-${gradId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#spark-${gradId})`} />
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={line}
      />
    </svg>
  )
}

function publicIdLabel(platform: string) {
  if (platform === 'douyin') return t('Douyin ID', '抖音号')
  if (platform === 'weixin-official') return t('Weixin ID', '公众号 ID')
  if (platform === 'xiaohongshu') return t('RedNote ID', '小红书号')
  return t('Public ID', '公开 ID')
}

function PlatformAccountCard({
  card,
  profile,
  locale
}: {
  card: AccountCardData
  profile?: Output<'account.profileRefresh'>
  locale: Locale
}) {
  const { account } = card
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

      {card.sparkline.length >= 2 && (
        <div className="dashAccountSparkWrap compact">
          <AccountSparkline values={card.sparkline} color={card.color} />
        </div>
      )}

      <div className="dashAccountCardFoot">
        {readAt ? (
          <span className="dashCardMeta">
            <small>{t('Last read', '读取时间')}</small>
            <time dateTime={readAt.toISOString()} title={readAt.toLocaleString(locale)}>
              {readAt.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}
            </time>
          </span>
        ) : card.deltaToday !== null || card.delta7d !== null ? (
          <div className="dashAccountDeltas">
            {card.deltaToday !== null && (
              <span className={'dashDeltaPill ' + (card.deltaToday >= 0 ? 'up' : 'down')}>
                {t('Today', '今日')} {formatDelta(card.deltaToday)}
              </span>
            )}
            {card.delta7d !== null && (
              <span className={'dashDeltaPill ' + (card.delta7d >= 0 ? 'up' : 'down')}>
                {t('7d', '7天')} {formatDelta(card.delta7d)}
              </span>
            )}
          </div>
        ) : card.hasError ? (
          <span className="dashDeltaPill warn">{t('Refresh paused', '采集受阻')}</span>
        ) : sessionWarn ? (
          <span className="dashDeltaPill warn">{t('Sign-in needed', '需登录验证')}</span>
        ) : (
          <span className="dashDeltaPill muted">
            {account.instance
              ? t('Not synced yet', '未同步资料')
              : t('Local · unbound', '本地账号 · 未绑定')}
          </span>
        )}
        {card.unreadComments > 0 && (
          <span className="dashDeltaPill warn">
            {card.unreadComments} {t('unread', '未读')}
          </span>
        )}
      </div>
    </button>
  )
}

export function Dashboard() {
  const { data, activeJobs, socialTick } = state()
  const browser = useBrowserStatus()
  const locale: Locale = data?.locale === 'zh-CN' ? 'zh-CN' : 'en'

  const [summary, setSummary] = useState<Output<'social.dashboard'>>({
    jobs: [],
    watches: [],
    profiles: []
  })
  const [nowDate, setNowDate] = useState(() => new Date())
  const [refreshing, setRefreshing] = useState(false)

  async function reload() {
    const active = brand()
    setRefreshing(true)
    try {
      const social = await call('social.dashboard', { brand: active })
      if (brand() === active) setSummary(social)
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

  const nowMs = nowDate.getTime()
  const accounts = data?.accounts ?? []

  const audience = useMemo(
    () => buildAudienceSeries(accounts, summary.watches, summary.jobs, nowMs),
    [accounts, summary.watches, summary.jobs, nowMs]
  )

  const accountCards = useMemo(
    () => buildAccountCards(accounts, summary.watches, summary.jobs, nowMs),
    [accounts, summary.watches, summary.jobs, nowMs]
  )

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

  const useWatchHero = audience.total !== null
  const heroTotal = useWatchHero ? audience.total : profileSummary.totalFollowers
  const showBreakdownChart =
    audience.stackedDays.length < 2 &&
    profileSummary.bars.some((b) => b.followers !== null && b.followers > 0)

  const distributionSlices = useMemo(() => {
    if (useWatchHero) {
      return audience.slices.map((s) => ({
        platform: s.platform,
        color: s.color,
        value: s.value,
        sharePct: s.sharePct
      }))
    }
    return profileSummary.bars.map((b) => ({
      platform: b.platform,
      color: b.color,
      value: b.followers,
      sharePct:
        b.followers !== null && profileSummary.totalFollowers && profileSummary.totalFollowers > 0
          ? Number(((b.followers / profileSummary.totalFollowers) * 100).toFixed(1))
          : null
    }))
  }, [useWatchHero, audience.slices, profileSummary])

  const distributionTotal = useWatchHero ? audience.total : profileSummary.totalFollowers

  const browserOnline = !!browser?.instances.length
  const installedOffline = !browserOnline && browser?.installation === 'detected'
  const binding = data?.automationBinding ?? null
  const signedInCount = accounts.filter((a) => a.sessionStatus === 'signed-in').length
  const verifiedAny = accounts.some((a) => a.sessionStatus && a.sessionStatus !== 'unchecked')
  const unreadTotal = summary.watches.reduce(
    (sum, w) => sum + w.comments.filter((c) => !c.seen).length,
    0
  )
  const attentionJobCount = summary.jobs.filter((j) =>
    ['needs_user', 'uncertain', 'blocked'].includes(j.state)
  ).length

  const clock = formatClock(nowDate, locale)

  return (
    <section className="view dashView">
      <div className="dashViewInner">
        {/* Top status strip */}
        <div className="dashTopBar">
          <div className="dashTitleBlock">
            <h1>{t('Operations Dashboard', '社交账号总览')}</h1>
            <small className="dashSubtitle">
              {t(
                'Overall social account status & SQLite monitoring',
                '全平台社交账号状态与实采数据监控'
              )}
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
              className={'dashSysPill ' + (browserOnline ? 'ok' : 'danger')}
              onClick={() => {
                if (installedOffline) {
                  void run(async () => {
                    const status = await call('browser.launch', {})
                    state.setState({ browser: status })
                    notify(
                      status.instances.length
                        ? t('DSphere Browser connected', 'DSphere 浏览器已连接')
                        : t('Launch requested · waiting for extension', '已请求启动 · 等待浏览器连接')
                    )
                  })
                } else {
                  go('browser')
                }
              }}
            >
              <DS />
              <span className={'dot ' + (browserOnline ? 'online' : 'danger')} />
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
            <button type="button" className="primary sm" onClick={() => openQueueComposer()}>
              <Plus />
              {t('Queue post', '新建发布')}
            </button>
          </div>
        </div>

        {/* Tier 1: Full-width Top-Level Summary Chart Card */}
        <article className="dashCard dashAudienceCard">
          <div className="dashCardHead">
            <div className="dashAudienceHeadLeft">
              <h2>{t('Platform Reach & Account Overview', '全平台声量与账号总览')}</h2>
              <small>
                {t(
                  `${accounts.length} accounts across ${audience.platformCount} platforms · ${profileSummary.syncedAccounts} synced · SQLite`,
                  `${audience.platformCount} 个平台 · ${accounts.length} 个账号 · 已同步 ${profileSummary.syncedAccounts} 个 · SQLite`
                )}
              </small>
            </div>
            <div className="dashQuickMetrics">
              <button type="button" className="dashMiniStat" onClick={() => go('monitors')}>
                <small>{t('Monitors', '监测项')}</small>
                <b>{summary.watches.length}</b>
              </button>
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
              {useWatchHero ? (
                <>
                  {audience.deltaToday !== null && (
                    <span className={'dashDeltaPill ' + (audience.deltaToday >= 0 ? 'up' : 'down')}>
                      {t('Today', '今日')} {formatDelta(audience.deltaToday)}
                    </span>
                  )}
                  {audience.delta7d !== null && (
                    <span className={'dashDeltaPill ' + (audience.delta7d >= 0 ? 'up' : 'down')}>
                      {t('7d', '近 7 天')} {formatDelta(audience.delta7d)}
                    </span>
                  )}
                  {audience.delta30d !== null && (
                    <span className={'dashDeltaPill ' + (audience.delta30d >= 0 ? 'up' : 'down')}>
                      {t('30d', '近 30 天')} {formatDelta(audience.delta30d)}
                    </span>
                  )}
                  {audience.deltaToday === null &&
                    audience.delta7d === null &&
                    audience.delta30d === null && (
                      <span className="dashDeltaPill muted">
                        {t('Baseline building', '等待次日对比基线')}
                      </span>
                    )}
                </>
              ) : profileSummary.syncedAccounts > 0 ? (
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
                  {t('Awaiting first sample', '等待首次同步或监测采集')}
                </span>
              )}
            </div>
          </div>

          {/* Horizontal Multi-Platform Share Bar */}
          {distributionSlices.length > 0 && (
            <>
              <div className="dashDistBar" aria-hidden>
                {distributionSlices.map((s) => {
                  const pct =
                    distributionTotal && distributionTotal > 0 && s.value !== null
                      ? Math.max(3, (s.value / distributionTotal) * 100)
                      : 100 / distributionSlices.length
                  return (
                    <span
                      key={s.platform}
                      style={{
                        width: `${pct}%`,
                        background: s.value !== null ? s.color : 'var(--dsw-alias-border-l2)'
                      }}
                      title={`${platformDisplayName(s.platform, locale)}: ${s.value !== null ? s.value.toLocaleString() : '—'}`}
                    />
                  )
                })}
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

          {/* Top-level summary chart: 30-day stacked area OR platform breakdown bar chart */}
          {showBreakdownChart ? (
            <PlatformBreakdownChart summary={profileSummary} locale={locale} />
          ) : (
            <StackedAreaChart audience={audience} locale={locale} />
          )}

          <small className="dashCardFootNote">
            {t(
              'All numbers are read directly from SQLite samples captured via DSphere Browser. Missing observations show —.',
              '数据全部读取自 DSphere 浏览器采集并落盘 SQLite 的实测样本；未采集项显示 —。'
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
              {accountCards.map((card) => (
                <PlatformAccountCard
                  key={card.account.id}
                  card={card}
                  profile={profileByAccount.get(card.account.id)}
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
