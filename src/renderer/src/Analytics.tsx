import { useEffect, useState } from 'react'
import { BarChart3, Check, Download, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react'
import type { Output } from '../../shared/api'
import { PlatformCombobox } from './Combobox'
import { Drawer } from './Drawer'
import { AccountName, DS } from './Identity'
import { brand, call, notify, openCampaignFromIdea, run, state, t } from './state'
import './operations.css'

type Overview = Output<'analytics.overview'>
type Benchmarks = Output<'analytics.benchmarks'>

const BENCHMARK_PLATFORMS = [
  'xiaohongshu',
  'douyin',
  'weixin-official',
  'tiktok',
  'facebook',
  'youtube',
  'instagram',
  'x',
  'linkedin'
]

export function Analytics() {
  const { data, socialTick } = state()
  const [days, setDays] = useState(30)
  const [overview, setOverview] = useState<Overview | null>(null)
  const [benchmarks, setBenchmarks] = useState<Benchmarks>({ accounts: [], posts: [] })
  const [reportMd, setReportMd] = useState('')
  const [addingBenchmark, setAddingBenchmark] = useState(false)
  const [benchPlatform, setBenchPlatform] = useState('xiaohongshu')
  const [benchLabel, setBenchLabel] = useState('')
  const [benchHandle, setBenchHandle] = useState('')
  const [benchUrl, setBenchUrl] = useState('')

  async function reload() {
    const active = brand()
    const [ov, bm] = await Promise.all([
      call('analytics.overview', { brand: active, days }),
      call('analytics.benchmarks', { brand: active })
    ])
    if (brand() !== active) return
    setOverview(ov)
    setBenchmarks(bm)
  }

  useEffect(() => {
    void reload().catch(() => {})
  }, [data?.active, days, socialTick])

  const locale = data?.locale === 'zh-CN' ? 'zh-CN' : 'en'
  const maxPillar = Math.max(...(overview?.pillarAttribution.map((p) => p.variants) ?? [1]), 1)

  return (
    <section className="view">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('Analytics & Benchmarks', '数据复盘与对标监控')}</h1>
            <small>
              {t(
                'Strictly read from committed local SQLite scrapes · Platform metric definitions are never summed · Missing values stay —',
                '严格读取已提交的本地 SQLite 实采记录 · 不同平台指标绝不混加 · 缺失字段保持为 —'
              )}
            </small>
          </div>
          <div className="segmented">
            {[7, 30, 90].map((d) => (
              <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>
                {d}d
              </button>
            ))}
          </div>
          <button type="button" className="sm" onClick={() => void reload()}>
            <RefreshCw />
            {t('Refresh', '刷新')}
          </button>
          <button
            type="button"
            className="primary sm"
            onClick={() =>
              run(async () => {
                const res = await call('analytics.exportReport', {
                  brand: brand(),
                  days,
                  locale,
                  saveToFolder: true
                })
                setReportMd(res.markdown)
                notify(
                  res.savedPath
                    ? t('Report saved to folder', '复盘报告已导出至文件夹')
                    : t('Report preview generated from SQLite', '已基于本地 SQLite 生成复盘报告预览')
                )
              })
            }
          >
            <Download />
            {t('Generate Review Report', '生成复盘报告')}
          </button>
        </div>

        {/* Separated Platform Metric Rollups */}
        <div className="opsGrid4">
          {overview?.platformRollups.map((r) => (
            <article key={r.platform} className="opsCard">
              <AccountName platform={r.platform} />
              <div className="opsKpiVal">{r.total === null ? '—' : r.total.toLocaleString(locale)}</div>
              <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span className="opsPill info">{r.metricKey}</span>
                <small>
                  {r.sampledPosts} {t('sampled', '已采')}
                </small>
                {r.missingPosts > 0 && (
                  <span className="opsPill warn">
                    {r.missingPosts} {t('missing → —', '缺失记 —')}
                  </span>
                )}
              </div>
            </article>
          ))}
          <article className="opsCard">
            <small>{t('Verified Publications', '已核实发布数')}</small>
            <div className="opsKpiVal">{overview?.verifiedPubs ?? 0}</div>
            <small>
              {overview?.totalCampaigns ?? 0} {t('campaigns in workspace', '个工作区企划')}
            </small>
          </article>
        </div>

        <div className="opsMainSide">
          <article className="opsCard">
            <div className="opsCardHead">
              <h2>
                <BarChart3 />
                {t('Golden-Window Velocity (+2h → +7d)', '发后黄金窗口增速（+2h → +7d）')}
              </h2>
              {overview?.featuredWatch && (
                <AccountName
                  account={{
                    id: 'featured',
                    platform: overview.featuredWatch.platform,
                    label: overview.featuredWatch.accountLabel,
                    handle: ''
                  }}
                />
              )}
            </div>
            {overview?.featuredWatch ? (
              <div className="opsGrid4">
                {overview.velocity.map((pt) => (
                  <div
                    key={pt.checkpoint}
                    className="opsRowCard"
                    style={{ flexDirection: 'column', alignItems: 'flex-start' }}
                  >
                    <small>{pt.checkpoint}</small>
                    <strong style={{ fontSize: 18 }}>
                      {pt.postValue === null ? '—' : pt.postValue.toLocaleString(locale)}
                    </strong>
                    <small>
                      {t('Median', '中位数')}:{' '}
                      {pt.medianValue === null ? '—' : pt.medianValue.toLocaleString(locale)}
                    </small>
                  </div>
                ))}
              </div>
            ) : (
              <small>
                {t(
                  'Sync published posts over time to plot +2h / +24h / +72h / +7d velocity against your own SQLite median.',
                  '持续同步已发布作品后，此处将基于本地 SQLite 样本绘制 +2h/+24h/+72h/+7d 增速曲线。'
                )}
              </small>
            )}
          </article>

          <article className="opsCard">
            <div className="opsCardHead">
              <h2>{t('Content Pillar Attribution', '内容栏目表现分布')}</h2>
            </div>
            <div className="opsStack">
              {(overview?.pillarAttribution ?? []).map((p) => (
                <div key={p.pillar} className="opsRowCard">
                  <div className="opsRowBody">
                    <div className="opsRowTitle">
                      <span>{p.pillar}</span>
                      <span className="push" />
                      <small>
                        {p.campaigns} {t('campaigns', '企划')} · {p.variants} {t('variants', '版本')}
                      </small>
                    </div>
                    <div
                      style={{
                        height: 6,
                        borderRadius: 99,
                        background: 'var(--dsw-alias-border-l2)',
                        overflow: 'hidden'
                      }}
                    >
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.round((p.variants / maxPillar) * 100)}%`,
                          background: 'var(--dsw-alias-state-business-primary)'
                        }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </article>
        </div>

        {/* External Competitor / Benchmark Watchlist */}
        <article className="opsCard">
          <div className="opsCardHead">
            <div>
              <h2>{t('Competitor & Benchmark Watchlist', '竞品与对标账号监控')}</h2>
              <small>
                {t(
                  'External read-only benchmark records — strictly isolated from owned Dashboard account totals',
                  '外部对标样本严格与自有账号统计隔离，绝不混入控制台粉丝与互动汇总'
                )}
              </small>
            </div>
            <button
              type="button"
              className="primary sm"
              onClick={() => {
                setBenchLabel('')
                setBenchHandle('')
                setBenchUrl('')
                setAddingBenchmark(true)
              }}
            >
              <Plus />
              {t('Add benchmark', '添加对标')}
            </button>
          </div>

          {benchmarks.accounts.length > 0 ? (
            <table className="opsTable">
              <thead>
                <tr>
                  <th>{t('Benchmark Account', '对标账号')}</th>
                  <th>{t('Captured Posts', '已采样本')}</th>
                  <th>{t('Actions', '操作')}</th>
                </tr>
              </thead>
              <tbody>
                {benchmarks.accounts.map((acc) => {
                  const posts = benchmarks.posts.filter((p) => p.benchmarkId === acc.id)
                  const latest = posts[0]
                  return (
                    <tr key={acc.id}>
                      <td>
                        <AccountName
                          account={{
                            id: acc.id,
                            platform: acc.platform,
                            label: acc.label,
                            handle: acc.handle
                          }}
                        />
                      </td>
                      <td>
                        {latest ? (
                          <span>
                            <b>{latest.title}</b>{' '}
                            {latest.hookTag && <span className="opsPill info">{latest.hookTag}</span>}
                          </span>
                        ) : (
                          <small className="row" style={{ gap: 5 }}>
                            <DS />
                            {t(
                              '0 DSphere Browser benchmark posts captured yet',
                              '暂未通过 DSphere 浏览器采集到对标作品'
                            )}
                          </small>
                        )}
                      </td>
                      <td>
                        <div className="row" style={{ gap: 6 }}>
                          <button
                            type="button"
                            className="sm"
                            onClick={() =>
                              openCampaignFromIdea({
                                title: latest
                                  ? `Inspired by ${acc.label}: ${latest.title}`.slice(0, 120)
                                  : `Benchmark angle · ${acc.label}`,
                                pillar: 'Product Lab Test',
                                brief: latest
                                  ? `Reference benchmark (${acc.platform} · ${acc.label}): ${latest.title}\nSource: ${latest.url || acc.url}`
                                  : `Benchmark inspiration from ${acc.label} (${acc.url})`,
                                sourceUrl: latest?.url || acc.url
                              })
                            }
                          >
                            <Sparkles />
                            {t('Start Campaign', '转企划')}
                          </button>
                          <button
                            type="button"
                            className="bare sm"
                            aria-label={t('Delete benchmark', '删除对标')}
                            onClick={() =>
                              run(async () => {
                                await call('analytics.deleteBenchmark', { brand: brand(), id: acc.id })
                                await reload()
                              })
                            }
                          >
                            <Trash2 />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          ) : (
            <small>
              {t(
                'Add public benchmark accounts to track winning hooks and turn observations into Campaigns.',
                '添加公开对标账号，沉淀爆款钩子结构并一键转化为内容企划。'
              )}
            </small>
          )}
        </article>

        {reportMd && (
          <article className="opsCard">
            <div className="opsCardHead">
              <h2>{t('Review Report Preview (SQLite Truth)', '复盘报告预览（本地 SQLite 实采）')}</h2>
              <button type="button" className="sm ghost" onClick={() => setReportMd('')}>
                {t('Close', '关闭')}
              </button>
            </div>
            <pre className="opsPre">{reportMd}</pre>
          </article>
        )}

        {/* Right-side Drawer for adding benchmark account (with logo-bearing platform picker) */}
        {addingBenchmark && (
          <Drawer
            title={t('Add competitor benchmark', '添加对标账号')}
            close={() => setAddingBenchmark(false)}
            actions={
              <button
                type="button"
                className="primary"
                disabled={!benchLabel.trim()}
                onClick={() =>
                  run(async () => {
                    await call('analytics.addBenchmark', {
                      brand: brand(),
                      platform: benchPlatform,
                      label: benchLabel.trim(),
                      handle: benchHandle.trim(),
                      url: benchUrl.trim()
                    })
                    setAddingBenchmark(false)
                    await reload()
                    notify(t('Benchmark account added', '已添加对标账号'))
                  })
                }
              >
                <Check />
                {t('Save benchmark', '保存对标账号')}
              </button>
            }
          >
            <div className="form">
              <label>
                {t('Platform', '平台')}
                <PlatformCombobox
                  platformIds={BENCHMARK_PLATFORMS}
                  value={benchPlatform}
                  onChange={setBenchPlatform}
                  ariaLabel={t('Benchmark platform', '对标平台')}
                />
              </label>
              <label>
                {t('Benchmark account name', '对标账号名称')}
                <input
                  value={benchLabel}
                  placeholder={t('e.g. NordicGear Lab', '如：某行业标杆实验室')}
                  onChange={(e) => setBenchLabel(e.target.value)}
                />
              </label>
              <label>
                {t('Handle / Public ID (optional)', '公开 ID（可选）')}
                <input value={benchHandle} onChange={(e) => setBenchHandle(e.target.value)} />
              </label>
              <label>
                {t('Public profile URL (optional)', '公开主页链接（可选）')}
                <input value={benchUrl} onChange={(e) => setBenchUrl(e.target.value)} />
              </label>
            </div>
          </Drawer>
        )}
      </div>
    </section>
  )
}
