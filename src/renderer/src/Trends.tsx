import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
  TrendingUp
} from 'lucide-react'
import { platforms } from '../../shared/catalog'
import { TREND_INTERVALS, type TrendIntervalMinutes } from '../../shared/trends'
import type { Output } from '../../shared/api'
import { DS, Logo } from './Identity'
import { browserGuidance, browserLabel } from './browser'
import { brand, call, errorText, get, go, notify, runBackground, state, t } from './state'

type TrendPlatform = Output<'trends.list'>['platforms'][number]

function formatTimestamp(ms: number, locale: string) {
  return new Date(ms).toLocaleString(locale === 'zh-CN' ? 'zh-CN' : 'en-US', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function formatAge(ms: number, zh: boolean) {
  const diffMin = Math.max(0, Math.round((Date.now() - ms) / 60000))
  if (diffMin < 1) return zh ? '刚刚更新' : 'Just now'
  if (diffMin < 60) return zh ? `${diffMin} 分钟前` : `${diffMin}m ago`
  const diffHr = Math.round(diffMin / 60)
  if (diffHr < 24) return zh ? `${diffHr} 小时前` : `${diffHr}h ago`
  const diffDay = Math.round(diffHr / 24)
  return zh ? `${diffDay} 天前` : `${diffDay}d ago`
}

function trendErrorCopy(code: string, platformName: string) {
  switch (code) {
    case 'needs-auth':
      return t(
        `${platformName} requires sign-in before showing trending topics. Click "Open in DSphere", sign in once, then click "Scrape now".`,
        `${platformName} 需要先登录后才能读取热点榜单。请点击“在 DSphere 中打开”完成登录，再点击“立即采集”。`
      )
    case 'connection':
      return (
        browserGuidance(get().browser) ||
        t(
          'DSphere Browser is offline or unreachable. Launch DSphere Browser and try again.',
          'DSphere 浏览器未连接或已离线。请启动 DSphere 浏览器后重试。'
        )
      )
    case 'denied':
      return t(
        `${platformName} redirected away from its built-in trend page. Open it in DSphere Browser to inspect.`,
        `${platformName} 跳转离开了内置热点页。请在 DSphere 浏览器中打开查看。`
      )
    case 'unsupported':
      return t(
        `No ranked topics were detected on ${platformName}'s trend page right now. Try opening it in DSphere Browser to verify the page loaded.`,
        `当前未在 ${platformName} 热点页识别到榜单条目，可在 DSphere 浏览器中打开确认页面加载状态。`
      )
    default:
      return t(
        `Could not refresh ${platformName} trends right now. Any previously saved database snapshot remains available below.`,
        `暂时无法刷新 ${platformName} 热点，下方仍保留上次已保存的数据库快照。`
      )
  }
}

export function Trends() {
  const { data, browser, socialTick } = state()
  const locale = data?.locale ?? 'en'
  const zh = locale === 'zh-CN'
  const [items, setItems] = useState<TrendPlatform[]>([])
  const [selected, setSelected] = useState<string>('douyin')
  const [sampleIndex, setSampleIndex] = useState(0)
  const [scraping, setScraping] = useState<Record<string, boolean>>({})
  const [scrapingAll, setScrapingAll] = useState(false)
  const [loading, setLoading] = useState(true)
  const autoTriggered = useRef<Set<string>>(new Set())

  const browserOnline = !!browser?.instances.length

  async function reload() {
    const active = brand()
    const res = await call('trends.list', { brand: active })
    if (brand() !== active) return
    setItems(res.platforms)
    setLoading(false)
    if (res.platforms.length && !res.platforms.some((p) => p.platform === selected)) {
      setSelected(res.platforms[0].platform)
    }
  }

  useEffect(() => {
    setLoading(true)
    void reload().catch(() => {
      setLoading(false)
      notify(t('Could not load platform trends', '无法加载平台趋势'), true)
    })
  }, [data?.active, socialTick])

  const current = items.find((p) => p.platform === selected) ?? items[0]
  const currentMeta = current ? platforms.find((p) => p.id === current.platform) : undefined
  const currentName = currentMeta?.name[locale] ?? current?.platform ?? ''
  const isScrapingCurrent = !!(current && scraping[current.platform])
  const enabledCount = items.filter((p) => p.enabled).length

  useEffect(() => {
    setSampleIndex(0)
  }, [selected])

  async function scrapePlatform(platformId: string, silent = false) {
    if (scraping[platformId]) return
    setScraping((prev) => ({ ...prev, [platformId]: true }))
    try {
      const sample = await call('trends.scrape', { brand: brand(), platform: platformId })
      await reload()
      setSampleIndex(0)
      if (!silent) {
        const meta = platforms.find((p) => p.id === platformId)
        const name = meta?.name[locale] ?? platformId
        notify(
          t(
            `Scraped ${sample.items.length} trending topics from ${name}`,
            `已从${name}采集 ${sample.items.length} 条热门话题`
          )
        )
      }
    } catch (err) {
      await reload().catch(() => {})
      if (!silent) {
        notify(errorText(err).message, true)
      }
    } finally {
      setScraping((prev) => {
        const next = { ...prev }
        delete next[platformId]
        return next
      })
    }
  }

  // Automatically scrape the selected platform when DSphere Browser is online and
  // no snapshot exists yet (or its scheduled due time has elapsed).
  useEffect(() => {
    if (!browserOnline || !current || loading) return
    if (!current.enabled || scraping[current.platform]) return
    const needsFirstScrape = !current.history.length && !current.error
    const isDue = current.due !== null && current.due <= Date.now()
    if (!needsFirstScrape && !isDue) return
    const sessionKey = `${brand()}:${current.platform}`
    if (autoTriggered.current.has(sessionKey)) return
    autoTriggered.current.add(sessionKey)
    void scrapePlatform(current.platform, true)
  }, [
    browserOnline,
    current?.platform,
    current?.enabled,
    current?.history.length,
    current?.due,
    loading
  ])

  async function handleScrapeAll() {
    if (scrapingAll || !enabledCount) return
    setScrapingAll(true)
    try {
      const res = await call('trends.scrapeAll', { brand: brand() })
      await reload()
      notify(
        t(
          `Scraped ${res.scraped} platform${res.scraped === 1 ? '' : 's'}${res.failed ? ` · ${res.failed} unavailable` : ''}`,
          `已完成 ${res.scraped} 个平台采集${res.failed ? ` · ${res.failed} 个暂不可用` : ''}`
        ),
        res.scraped === 0 && res.failed > 0
      )
    } catch (err) {
      notify(errorText(err).message, true)
    } finally {
      setScrapingAll(false)
    }
  }

  async function updateConfig(
    platformId: string,
    patch: { enabled?: boolean; intervalMinutes?: TrendIntervalMinutes }
  ) {
    try {
      await call('trends.configure', { brand: brand(), platform: platformId, ...patch })
      await reload()
    } catch (err) {
      notify(errorText(err).message, true)
    }
  }

  function openInDsphere(platformId: string) {
    return runBackground(async () => {
      await call('trends.openInBrowser', { brand: brand(), platform: platformId })
      notify(t('Opened trend page in DSphere Browser', '已在 DSphere 浏览器中打开热点页'))
    })
  }

  const activeSample = current?.history[sampleIndex] ?? current?.history[0] ?? null

  return (
    <section className="view trendsView">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('Trends', '趋势监测')}</h1>
            <small>
              {t(
                'Platform-level trending topics · Built-in trend pages scraped automatically via DSphere Browser into the local database',
                '平台级热点榜单 · 内置各平台热点页，通过 DSphere 浏览器自动采集并存入本地数据库'
              )}
            </small>
          </div>
          <button
            disabled={!browserOnline || scrapingAll || enabledCount === 0}
            onClick={() => void handleScrapeAll()}
          >
            {scrapingAll ? <Loader2 className="spin" /> : <Sparkles />}
            {t(`Scrape enabled (${enabledCount})`, `批量采集 (${enabledCount})`)}
          </button>
          <button
            className="primary"
            disabled={!current || !browserOnline || isScrapingCurrent}
            onClick={() => current && void scrapePlatform(current.platform)}
          >
            {isScrapingCurrent ? <Loader2 className="spin" /> : <RefreshCw />}
            {t('Scrape now', '立即采集')}
          </button>
        </div>

        <div
          className="trendsPlatformStrip"
          role="tablist"
          aria-label={t('Social media platforms', '社交媒体平台')}
        >
          {items.map((item) => {
            const meta = platforms.find((p) => p.id === item.platform)
            const name = meta?.name[locale] ?? item.platform
            const active = current?.platform === item.platform
            const count = item.history[0]?.items.length ?? 0
            const busyHere = !!scraping[item.platform]
            return (
              <button
                key={item.platform}
                type="button"
                role="tab"
                aria-selected={active}
                className={'trendPlatformChip' + (active ? ' active' : '')}
                onClick={() => setSelected(item.platform)}
              >
                {meta && <Logo mark={{ color: meta.logo.color, paths: [meta.logo.path] }} />}
                <span className="trendPlatformChipName">{name}</span>
                {busyHere ? (
                  <Loader2 className="spin trendChipSpinner" aria-hidden />
                ) : count > 0 ? (
                  <span className="trendChipCount">{count}</span>
                ) : item.enabled ? (
                  <span
                    className="trendAutoDot"
                    title={t('Auto-scrape enabled', '已开启自动采集')}
                    aria-hidden
                  />
                ) : null}
              </button>
            )
          })}
        </div>

        {!browserOnline && (
          <div className="trendsBanner warn" role="status">
            <DS />
            <div className="trendsBannerText">
              <b>
                {browserGuidance(browser)
                  ? t('DSphere Browser · ', 'DSphere 浏览器 · ') + browserLabel(browser)
                  : t('DSphere Browser is offline', 'DSphere 浏览器未连接')}
              </b>
              <small>
                {browserGuidance(browser) ||
                  t(
                    'Start DSphere Browser to scrape live trending topics automatically. Previously saved database snapshots remain viewable below.',
                    '启动 DSphere 浏览器即可自动采集实时热点。下方仍可查看之前保存的数据库历史快照。'
                  )}
              </small>
            </div>
            <button className="sm" onClick={() => go('browser')}>
              {t('Open DSphere setup', '查看 DSphere 配置')}
            </button>
          </div>
        )}

        {current && (
          <div className="trendsPanel" role="tabpanel" aria-label={currentName}>
            <div className="trendsPanelHeader">
              <div className="trendsPanelIdentity">
                <span className="trendsPlatformBadge" title={currentName}>
                  {currentMeta && (
                    <Logo mark={{ color: currentMeta.logo.color, paths: [currentMeta.logo.path] }} />
                  )}
                </span>
                <div className="trendsPanelTitles">
                  <div className="trendsTitleLine">
                    <h2>{currentName}</h2>
                    <span className="pill muted">{current.label[locale]}</span>
                  </div>
                  <div className="trendsUrlLine">
                    <span className="trendsUrlText" title={current.url}>
                      {current.url}
                    </span>
                    <button
                      type="button"
                      className="sm ghost"
                      aria-label={t('Copy trend page URL', '复制热点页地址')}
                      onClick={() => {
                        void navigator.clipboard?.writeText(current.url)
                        notify(t('Trend page URL copied', '已复制热点页地址'))
                      }}
                    >
                      <Copy />
                    </button>
                    <button
                      type="button"
                      className="sm ghost"
                      disabled={!browserOnline}
                      onClick={() => void openInDsphere(current.platform)}
                    >
                      <ExternalLink />
                      {t('Open in DSphere', '在 DSphere 中打开')}
                    </button>
                  </div>
                </div>
              </div>

              <div className="trendsAutoControls">
                <label className="trendsSwitchLabel">
                  <span>{t('Auto-scrape', '自动采集')}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={current.enabled}
                    aria-label={t(`Auto-scrape ${currentName}`, `自动采集 ${currentName}`)}
                    className={'trendsSwitch' + (current.enabled ? ' on' : '')}
                    onClick={() => void updateConfig(current.platform, { enabled: !current.enabled })}
                  >
                    <span className="trendsSwitchThumb" />
                  </button>
                </label>
                <select
                  aria-label={t('Scrape interval', '采集频率')}
                  value={current.intervalMinutes}
                  disabled={!current.enabled}
                  onChange={(e) =>
                    void updateConfig(current.platform, {
                      intervalMinutes: Number(e.target.value) as TrendIntervalMinutes
                    })
                  }
                >
                  {TREND_INTERVALS.map((mins) => (
                    <option key={mins} value={mins}>
                      {mins === 0
                        ? t('Manual only', '仅手动')
                        : mins === 30
                          ? t('Every 30 min', '每 30 分钟')
                          : mins === 60
                            ? t('Every 1 hour', '每 1 小时')
                            : t('Every 6 hours', '每 6 小时')}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="trendsMetaRow">
              <div className="trendsMetaLeft">
                {isScrapingCurrent ? (
                  <span className="pill ok">
                    <Loader2 className="spin" />
                    {t(
                      'Scraping top trending topics via DSphere Browser…',
                      '正在通过 DSphere 浏览器采集热门趋势…'
                    )}
                  </span>
                ) : activeSample ? (
                  <>
                    <span className="pill muted">
                      <DS />
                      {t('Database · DSphere Browser', '数据库 · DSphere 浏览器')}
                    </span>
                    <span className="trendsMetaText">
                      <Clock />
                      {formatAge(activeSample.at, zh)} · {formatTimestamp(activeSample.at, locale)}
                    </span>
                    <span className="trendsMetaText">
                      {t(
                        `${activeSample.items.length} topics`,
                        `共 ${activeSample.items.length} 条话题`
                      )}
                    </span>
                  </>
                ) : (
                  <span className="trendsMetaText">
                    <Clock />
                    {t('No saved snapshot yet', '暂无本地数据库快照')}
                  </span>
                )}
              </div>

              {current.history.length > 1 && (
                <select
                  className="trendsHistorySelect"
                  aria-label={t('Saved snapshots', '历史快照')}
                  value={sampleIndex}
                  onChange={(e) => setSampleIndex(Number(e.target.value))}
                >
                  {current.history.map((snap, idx) => (
                    <option key={snap.id} value={idx}>
                      {formatTimestamp(snap.at, locale)} ({snap.items.length})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {current.error && !isScrapingCurrent && (
              <div className="trendsBanner error" role="alert">
                <AlertCircle />
                <div className="trendsBannerText">
                  <span>{trendErrorCopy(current.error, currentName)}</span>
                </div>
                {browserOnline && (
                  <div className="trendsBannerActions">
                    <button
                      type="button"
                      className="sm"
                      onClick={() => void openInDsphere(current.platform)}
                    >
                      <ExternalLink />
                      {t('Open in DSphere', '在 DSphere 中打开')}
                    </button>
                    <button
                      type="button"
                      className="sm primary"
                      onClick={() => void scrapePlatform(current.platform)}
                    >
                      <RefreshCw />
                      {t('Retry', '重试')}
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeSample && activeSample.items.length > 0 ? (
              <div className="tableCard trendsTableCard">
                <table className="trendsTable">
                  <thead>
                    <tr>
                      <th className="trendsColRank">#</th>
                      <th>{t('Trending topic', '热门话题')}</th>
                      <th className="trendsColVol">{t('Heat / Volume', '热度')}</th>
                      <th className="trendsColAct" />
                    </tr>
                  </thead>
                  <tbody>
                    {activeSample.items.map((row) => (
                      <tr key={`${row.rank}:${row.topic}`}>
                        <td className="trendsColRank">
                          <span className={'trendRank' + (row.rank <= 3 ? ' top' : '')}>{row.rank}</span>
                        </td>
                        <td>
                          <div className="trendTopicCell">
                            <span className="trendTopicTitle">{row.topic}</span>
                            {row.tag && <span className="trendTopicTag">{row.tag}</span>}
                          </div>
                          {row.url && (
                            <div className="trendTopicUrl" title={row.url}>
                              {row.url}
                            </div>
                          )}
                        </td>
                        <td className="trendsColVol">
                          <span className="trendVolume">{row.volume || '—'}</span>
                        </td>
                        <td className="trendsColAct">
                          <button
                            type="button"
                            className="sm ghost"
                            onClick={() => {
                              const textOut = [row.topic, row.url || activeSample.url].join('\n')
                              void navigator.clipboard?.writeText(textOut)
                              notify(t('Trending topic copied', '已复制热门话题'))
                            }}
                          >
                            <Copy />
                            {t('Copy', '复制')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty trendsEmpty">
                {isScrapingCurrent ? <Loader2 className="spin" /> : <TrendingUp />}
                <h2>
                  {isScrapingCurrent
                    ? t(`Scraping ${currentName} trends…`, `正在采集${currentName}热点…`)
                    : t(`No ${currentName} trends saved yet`, `暂无${currentName}热点数据`)}
                </h2>
                <p>
                  {isScrapingCurrent
                    ? t(
                        'DSphere Browser is reading the built-in trend page and saving ranked topics into the local database.',
                        'DSphere 浏览器正在读取平台内置热点页，并将榜单持久化至本地数据库。'
                      )
                    : t(
                        'No social account configuration is needed. FreeSocial opens this platform’s built-in trend page in DSphere Browser and saves top trending topics into the local database.',
                        '无需绑定或配置平台账号。FreeSocial 会直接在 DSphere 浏览器中打开该平台内置热点页，并自动采集热门话题保存至本地数据库。'
                      )}
                </p>
                {!isScrapingCurrent && (
                  <button
                    className="primary"
                    disabled={!browserOnline}
                    onClick={() => void scrapePlatform(current.platform)}
                  >
                    <RefreshCw />
                    {t(`Scrape ${currentName} now`, `立即采集${currentName}热点`)}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
