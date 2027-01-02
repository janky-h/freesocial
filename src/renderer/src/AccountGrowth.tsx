import { useEffect, useId, useMemo, useState } from 'react'
import { CalendarDays, ChevronRight } from 'lucide-react'
import type { Output } from '../../shared/api'
import type { Account, Locale } from '../../shared/types'
import { profileMeasures } from './AccountCenter'
import { AccountCombobox } from './Combobox'
import { brand, call, openAccountCenter, t } from './state'
import {
  growthChange,
  growthDays,
  growthSeries,
  type GrowthPeriod,
  type ProfileDays
} from './accountGrowthSeries'
import './accountGrowth.css'

type Props = {
  accounts: Account[]
  profiles: Output<'social.dashboard'>['profiles']
  today: Date
  locale: Locale
}

export function AccountGrowth({ accounts, profiles, today, locale }: Props) {
  const [period, setPeriod] = useState<GrowthPeriod>(30)
  const [selected, select] = useState('')
  const synced = profiles.find((p) =>
    accounts.some((a) => a.id === p.accountId && a.instance && !a.pending)
  )
  const account =
    accounts.find((a) => a.id === selected) ??
    accounts.find((a) => a.id === synced?.accountId) ??
    accounts[0]
  const days = useMemo(() => growthDays(today, period), [today, period])
  const saved = profiles.find((p) => p.accountId === account.id)
  const workspace = brand()
  // Keep the same account in view when another account finishes a background sync.
  useEffect(() => {
    if (synced && !accounts.some((a) => a.id === selected)) select(synced.accountId)
  }, [accounts, synced, selected])

  return (
    <article className="dashCard growthCard" aria-labelledby="growthTitle">
      <div className="dashCardHead">
        <h2 id="growthTitle">{t('Account growth', '账号增长')}</h2>
        <AccountCombobox
          accounts={accounts}
          value={account.id}
          onChange={select}
          ariaLabel={t('Growth by account', '选择增长图表账号')}
        />
        <div className="segmented" role="group" aria-label={t('Date range', '日期范围')}>
          {([7, 30, 90] as const).map((n) => (
            <button key={n} aria-pressed={period === n} onClick={() => setPeriod(n)}>
              {t(n + 'D', n + ' 天')}
            </button>
          ))}
        </div>
      </div>
      {saved && account.instance && !account.pending ? (
        <History
          key={JSON.stringify([
            workspace,
            account.id,
            account.instance,
            account.workId,
            account.centerUrl,
            days[0],
            days.at(-1)
          ])}
          workspace={workspace}
          id={account.id}
          days={days}
          locale={locale}
          profiles={profiles}
        />
      ) : (
        <div className="growthMessage">
          {t(
            'Sync and confirm a profile in Account Center to start tracking growth.',
            '在账号中心同步并确认资料后，即可查看增长趋势。'
          )}
        </div>
      )}
      <div className="growthFooter">
        <small>
          {t(
            'Last confirmed sync per day. Gaps indicate missing readings.',
            '每日取最后一次确认的同步数据，缺失的记录留空。'
          )}
        </small>
        <button className="sm ghost" onClick={() => openAccountCenter(account.id)}>
          {t('Account Center', '账号中心')}
          <ChevronRight />
        </button>
      </div>
    </article>
  )
}

function History({
  workspace,
  id,
  days,
  locale,
  profiles
}: {
  workspace: string
  id: string
  days: string[]
  locale: Locale
  profiles: Props['profiles']
}) {
  const [rows, setRows] = useState<ProfileDays>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const from = days[0],
    to = days.at(-1)!
  useEffect(() => {
    let removed = false
    setFailed(false)
    call('account.profileDays', { brand: workspace, id, from, to }).then(
      (result) => {
        if (!removed) setRows(result)
      },
      () => {
        if (!removed) setFailed(true)
      }
    )
    return () => {
      removed = true
    }
  }, [workspace, id, from, to, profiles, retry])

  if (failed)
    return (
      <div className="growthMessage" role="alert">
        {t('Could not load daily profile history.', '无法读取每日账号历史数据。')}
        <button className="sm" onClick={() => setRetry((n) => n + 1)}>
          {t('Retry', '重试')}
        </button>
      </div>
    )
  if (!rows)
    return (
      <div className="growthMessage" role="status">
        {t('Loading daily history…', '正在读取每日历史数据…')}
      </div>
    )
  if (!rows.length)
    return (
      <div className="growthMessage">
        {t('No confirmed profile syncs in this period.', '此时段内没有已确认的同步记录。')}
      </div>
    )
  return <Charts days={days} rows={rows} locale={locale} />
}

function Charts({ days, rows, locale }: { days: string[]; rows: ProfileDays; locale: Locale }) {
  const [cursor, setCursor] = useState<number>()
  const uid = useId()
  const index = cursor ?? days.indexOf(rows.at(-1)!.day)
  const row = rows.find((r) => r.day === days[index])
  const series = useMemo(
    () =>
      profileMeasures().map(([metric, label]) => ({
        metric,
        label,
        ...growthSeries(days, rows, metric)
      })),
    [days, rows, locale]
  )
  const short = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
    return days.map((d) => format.format(new Date(d + 'T12:00:00')))
  }, [days, locale])
  const date = new Date(days[index] + 'T12:00:00').toLocaleDateString(locale, { dateStyle: 'medium' })
  const last = days.length - 1

  return (
    <>
      <div className="growthReadout">
        <CalendarDays aria-hidden />
        <time dateTime={days[index]} title={row && new Date(row.observedAt).toLocaleString(locale)}>
          {date}
        </time>
        <span>{row ? t('Synced', '已同步') : t('No sync', '未同步')}</span>
        <span className="push" />
        <span>
          {t(
            `${rows.length} of ${days.length} days synced`,
            `已同步 ${rows.length} / ${days.length} 天`
          )}
        </span>
      </div>
      <div className="growthGrid">
        {series.map((s) => {
          const value = s.points[index]?.raw ?? '—'
          const delta = growthChange(s, index)
          const gradient = uid + '-' + s.metric
          return (
            <section className="growthTile" data-metric={s.metric} key={s.metric}>
              <h3>{s.label}</h3>
              <strong>{value}</strong>
              <div className="growthDelta">
                {delta ? (
                  <>
                    <span
                      className={
                        'dashDeltaPill ' +
                        (delta.value === 0 ? 'muted' : delta.value > 0 ? 'up' : 'down')
                      }
                    >
                      {delta.approximate && '≈'}
                      {delta.value > 0 ? '+' : ''}
                      {delta.value.toLocaleString(locale)}
                    </span>
                    <small>{t('since ', '较 ') + short[delta.start]}</small>
                  </>
                ) : (
                  <small>
                    {value === '—'
                      ? t('No reading', '暂无数据')
                      : s.segments[0]?.[0].index === index
                        ? t('First reading', '首次记录')
                        : t('Change unavailable', '暂无可比数据')}
                  </small>
                )}
              </div>
              <div className="growthGraph">
                {s.scale && (
                  <div className="growthScale" aria-hidden>
                    <small title={s.scale.high}>{s.scale.high}</small>
                    <small title={s.scale.low}>{s.scale.low}</small>
                  </div>
                )}
                <div
                  className="growthPlot"
                  role="slider"
                  tabIndex={0}
                  aria-label={s.label}
                  aria-valuemin={0}
                  aria-valuemax={last}
                  aria-valuenow={index}
                  aria-valuetext={date + ' · ' + value}
                  onPointerMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect()
                    if (rect.width)
                      setCursor(
                        Math.max(
                          0,
                          Math.min(last, Math.round(((e.clientX - rect.left) / rect.width) * last))
                        )
                      )
                  }}
                  onPointerLeave={() => setCursor(undefined)}
                  onBlur={() => setCursor(undefined)}
                  onKeyDown={(e) => {
                    const steps: Record<string, number | undefined> = {
                      ArrowLeft: index - 1,
                      ArrowRight: index + 1,
                      ArrowDown: index - 1,
                      ArrowUp: index + 1,
                      Home: 0,
                      End: last
                    }
                    if (e.key === 'Escape') setCursor(undefined)
                    const next = steps[e.key]
                    if (next === undefined) return
                    e.preventDefault()
                    setCursor(Math.max(0, Math.min(last, next)))
                  }}
                >
                  <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
                    <defs>
                      <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="currentColor" stopOpacity=".18" />
                        <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M0 6 H100 M0 50 H100 M0 94 H100"
                      className="growthGridLines"
                      vectorEffect="non-scaling-stroke"
                    />
                    {s.segments.map((segment) => {
                      const first = segment[0]
                      const path = 'M' + segment.map((p) => p.x + ',' + p.y).join(' L')
                      return (
                        <g key={first.index}>
                          <path d={path + ' V100 H' + first.x + ' Z'} fill={'url(#' + gradient + ')'} />
                          <path
                            d={path}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                          />
                        </g>
                      )
                    })}
                  </svg>
                  <i className="growthCursor" style={{ left: (index / last) * 100 + '%' }} />
                  {s.points.map(
                    (point, i) =>
                      point &&
                      (i === index || !s.points[i - 1] || !s.points[i + 1] || days.length === 7) && (
                        <i
                          key={i}
                          className={'growthDot' + (i === index ? ' current' : '')}
                          style={{ left: point.x + '%', top: point.y + '%' }}
                        />
                      )
                  )}
                </div>
                <div className="growthAxis">
                  <small>{short[0]}</small>
                  <small>{short[last]}</small>
                </div>
              </div>
            </section>
          )
        })}
      </div>
    </>
  )
}
