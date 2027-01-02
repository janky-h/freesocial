import { Briefing, routineLabel } from './Briefing'
import { useEffect, useState } from 'react'
import { BarChart3, Check, ChevronRight, Clock, History, Play, TrendingUp, Zap } from 'lucide-react'
import type { Output } from '../../shared/api'
import { EngineCombobox } from './Combobox'
import { Drawer } from './Drawer'
import { DS } from './Identity'
import { Identity } from './Social'
import { brand, call, notify, run, state, t } from './state'
import './operations.css'

type PlaybooksData = Output<'playbooks.list'>
type PlaybookItem = PlaybooksData['playbooks'][number]
type PlaybookRun = PlaybooksData['runs'][number]

function playbookMeta(templateKey: string) {
  if (templateKey === 'morning-briefing') {
    return {
      Icon: Zap,
      title: t('Morning Operations Briefing', '每日早间运营简报'),
      flow: t(
        'Verify sessions → Read SQLite profiles → Triage comments → Match FAQs → Human approval',
        '核验登录态 → 汇总账号快照 → 评论意向分诊 → 匹配 FAQ → 人工审阅'
      ),
      steps: [
        {
          label: t('Check DSphere Browser sessions (read-only)', '核验 DSphere 浏览器登录态（只读）'),
          gate: false
        },
        { label: t('Read confirmed SQLite profile snapshots', '汇总已确认的账号主页快照'), gate: false },
        {
          label: t(
            'Run local rule-based intent & risk triage on unread comments',
            '本地规则意向与客诉分诊'
          ),
          gate: false
        },
        {
          label: t('Match Brand Playbook FAQs for leads & risks', '匹配品牌大脑 FAQ 片段'),
          gate: false
        },
        { label: t('Pause for Human Approval in Today', '暂停 · 交由今日工作台人工审阅'), gate: true }
      ]
    }
  }
  if (templateKey === 'trend-to-campaign') {
    return {
      Icon: TrendingUp,
      title: t('Trend & Benchmark-to-Campaign Pitch', '热点与对标转企划提案'),
      flow: t(
        'SQLite trends → Competitor watchlists → Align Brand Playbook → Human angle selection',
        '本地热点快照 → 对标账号爆款 → 匹配品牌栏目 → 人工选题'
      ),
      steps: [
        { label: t('Read committed Trend snapshots from SQLite', '读取本地热点快照'), gate: false },
        { label: t('Read isolated Competitor Watchlists', '读取外部对标账号爆款'), gate: false },
        { label: t('Score against Brand Playbook pillars', '按品牌大脑栏目配比评分'), gate: false },
        {
          label: t('Pause for Operator Selection in Campaigns', '暂停 · 由运营选择采纳哪套选题'),
          gate: true
        }
      ]
    }
  }
  return {
    Icon: BarChart3,
    title: t('Post-Publish Golden-Window Tracker', '发后黄金窗口增速追踪'),
    flow: t(
      'Verified posts (7d) → +2h/+24h/+72h/+7d velocity → Compare median → Local alert only',
      '近 7 天核实发布 → +2h/+24h/+72h/+7d 增速 → 对比中位数 → 仅本地提醒'
    ),
    steps: [
      {
        label: t('Scan verified publications from last 7 days', '扫描近 7 天已核实发布作品'),
        gate: false
      },
      { label: t('Compute +2h / +24h / +72h / +7d velocity', '计算黄金窗口增速曲线'), gate: false },
      { label: t('Compare against account SQLite median', '对比本账号历史实采中位数'), gate: false },
      {
        label: t('Notify breakout locally (no outbound actions)', '仅本地爆款提醒（无自动外发）'),
        gate: true
      }
    ]
  }
}

export function Playbooks() {
  const { data, socialTick, profile } = state()
  const [list, setList] = useState<PlaybooksData>({ playbooks: [], runs: [] })
  const [briefing, showBriefing] = useState(false)
  const [tab, setTab] = useState<'playbooks' | 'history'>('playbooks')
  const [selected, setSelected] = useState<PlaybookItem | null>(null)
  const [inspectRun, setInspectRun] = useState<PlaybookRun | null>(null)
  const [enabledDraft, setEnabledDraft] = useState(false)
  const [timeDraft, setTimeDraft] = useState('08:30')
  const [engineDraft, setEngineDraft] = useState('')

  async function reload() {
    const active = brand()
    const res = await call('playbooks.list', { brand: active })
    if (brand() === active) setList(res)
  }

  useEffect(() => {
    void reload().catch(() => {})
  }, [data?.active, socialTick])

  const defaultEngine = profile || data?.automationBinding?.engine || ''
  const locale = data?.locale === 'zh-CN' ? 'zh-CN' : 'en'

  function openPlaybook(pb: PlaybookItem) {
    if (pb.templateKey === 'morning-briefing') return showBriefing(true)
    setSelected(pb)
    setEnabledDraft(pb.enabled)
    setTimeDraft(pb.scheduleHhmm || '08:30')
    setEngineDraft(pb.engine || defaultEngine)
  }

  return (
    <section className="view quietPage">
      <div className="viewInner">
        <div
          className="segmented quietTabs"
          role="tablist"
          aria-label={t('Playbooks views', '剧本视图')}
        >
          <button
            type="button"
            role="tab"
            aria-pressed={tab === 'playbooks'}
            onClick={() => setTab('playbooks')}
          >
            <Zap />
            {t('Playbooks', '自动化剧本')}
            <small className="quietCount">{list.playbooks.length}</small>
          </button>
          <button
            type="button"
            role="tab"
            aria-pressed={tab === 'history'}
            onClick={() => setTab('history')}
          >
            <History />
            {t('Run history', '运行记录')}
            <small className="quietCount">{list.runs.length}</small>
          </button>
        </div>

        <div className="heading">
          <div>
            <h1>{t('Operator Playbooks', '自动化剧本')}</h1>
            <small>
              {t(
                'Repeatable read-only routines · Every playbook halts cleanly before any external publish or reply',
                '可复用的只读采集与分诊剧本 · 所有运行均在对外发布或回复前强制暂停等待人工批准'
              )}
            </small>
          </div>
          <span className="pill muted">
            <DS />
            {t('Read-only · Approval gated', '只读 · 人工门控')}
          </span>
        </div>

        {tab === 'playbooks' ? (
          <section className="card quietCard">
            {list.playbooks.map((pb) => {
              const meta = playbookMeta(pb.templateKey)
              const Icon = meta.Icon
              const activeEngine = pb.engine || defaultEngine
              return (
                <div key={pb.id} className="quietRowWrap">
                  <button type="button" className="quietRow" onClick={() => openPlaybook(pb)}>
                    <Icon className="quietIcon" />
                    <div className="quietRowMain">
                      <div className="quietRowTitle">
                        <strong>{meta.title}</strong>
                        {activeEngine && <Identity id={activeEngine} />}
                      </div>
                      <p>{meta.flow}</p>
                      {pb.lastRunAt && (
                        <small>
                          {t('Last run', '上次运行')} · {new Date(pb.lastRunAt).toLocaleString(locale)} ·{' '}
                          {routineLabel(pb.lastStatus)}
                        </small>
                      )}
                    </div>
                    <span className={'quietStatus ' + (pb.enabled ? 'ok' : '')}>
                      <Clock style={{ width: 13, height: 13 }} />
                      {pb.enabled
                        ? t(`Daily ${pb.scheduleHhmm || '08:30'}`, `每日 ${pb.scheduleHhmm || '08:30'}`)
                        : t('On-demand', '按需运行')}
                    </span>
                    <ChevronRight className="quietChevron" />
                  </button>
                </div>
              )
            })}
          </section>
        ) : (
          <section className="card quietCard">
            {list.runs.length > 0 ? (
              list.runs.slice(0, 12).map((r) => {
                const pb = list.playbooks.find((p) => p.id === r.playbookId)
                const meta = pb ? playbookMeta(pb.templateKey) : null
                return (
                  <button key={r.id} type="button" className="quietRow" onClick={() => setInspectRun(r)}>
                    <History className="quietIcon" />
                    <div className="quietRowMain">
                      <strong>{meta?.title ?? pb?.name ?? r.playbookId}</strong>
                      <p>{r.summary}</p>
                    </div>
                    <span className="opsPill warn">{routineLabel(r.status)}</span>
                    <small className="quietMono">{new Date(r.startedAt).toLocaleString(locale)}</small>
                    <ChevronRight className="quietChevron" />
                  </button>
                )
              })
            ) : (
              <div className="empty">
                <History />
                <h2>{t('No playbook runs yet', '暂无运行记录')}</h2>
                <p>
                  {t(
                    'Select a playbook to inspect its steps, configure schedule, or run it now.',
                    '点击任意剧本即可查看执行步骤、配置定时或立即运行。'
                  )}
                </p>
              </div>
            )}
          </section>
        )}

        {briefing && (
          <Briefing
            key={data!.active}
            close={() => {
              showBriefing(false)
              void reload().catch(() => {})
            }}
          />
        )}
        {/* Right-side Drawer: Inspect, Configure & Run Playbook */}
        {selected && (
          <Drawer
            title={playbookMeta(selected.templateKey).title}
            close={() => setSelected(null)}
            actions={
              <>
                <button
                  type="button"
                  onClick={() =>
                    run(async () => {
                      await call('playbooks.save', {
                        brand: brand(),
                        id: selected.id,
                        enabled: enabledDraft,
                        scheduleHhmm: timeDraft,
                        engine: engineDraft
                      })
                      setSelected(null)
                      await reload()
                      notify(t('Playbook configuration saved', '剧本配置已保存'))
                    })
                  }
                >
                  <Check />
                  {t('Save configuration', '保存配置')}
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() =>
                    run(async () => {
                      const res = await call('playbooks.run', { brand: brand(), id: selected.id })
                      setSelected(null)
                      await reload()
                      notify(res.summary)
                    })
                  }
                >
                  <Play />
                  {t('Run now', '立即运行')}
                </button>
              </>
            }
          >
            <div className="form">
              <div className="opsStack" style={{ gap: 6 }}>
                <small>{t('Workflow steps', '执行步骤')}</small>
                {playbookMeta(selected.templateKey).steps.map((st, idx) => (
                  <div key={idx} className={'opsRowCard ' + (st.gate ? 'warn' : '')}>
                    <span className={'opsPill ' + (st.gate ? 'warn' : '')}>
                      {st.gate ? '✋' : idx + 1}
                    </span>
                    <span style={{ fontSize: 13 }}>{st.label}</span>
                  </div>
                ))}
              </div>

              <label className="consent">
                <input
                  type="checkbox"
                  checked={enabledDraft}
                  onChange={(e) => setEnabledDraft(e.target.checked)}
                />
                {t(
                  'Enable daily schedule (requires System Tray mode)',
                  '启用每日定时执行（需在设置中开启托盘常驻模式）'
                )}
              </label>
              <label>
                {t('Daily run time (local)', '每日运行时间（本地时间）')}
                <input type="time" value={timeDraft} onChange={(e) => setTimeDraft(e.target.value)} />
              </label>
              <label>
                {t('Assigned engine', '执行引擎')}
                <EngineCombobox value={engineDraft} onChange={setEngineDraft} />
              </label>
            </div>
          </Drawer>
        )}

        {/* Right-side Drawer: Inspect Playbook Run Audit Trace */}
        {inspectRun && (
          <Drawer
            title={t('Playbook run audit trace', '剧本运行步骤审计')}
            close={() => setInspectRun(null)}
          >
            <div className="opsStack" style={{ gap: 10 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="opsPill warn">{routineLabel(inspectRun.status)}</span>
                <small>{new Date(inspectRun.startedAt).toLocaleString(locale)}</small>
              </div>
              {inspectRun.steps.map((st, idx) => (
                <div key={st.key + idx} className={'opsRowCard ' + (st.status === 'gate' ? 'warn' : '')}>
                  <span className={'opsPill ' + (st.status === 'gate' ? 'warn' : 'ok')}>
                    {st.status === 'gate' ? '✋' : idx + 1}
                  </span>
                  <div className="opsRowBody">
                    <div className="opsRowTitle">{st.label}</div>
                    <small>{st.detail}</small>
                  </div>
                </div>
              ))}
            </div>
          </Drawer>
        )}
      </div>
    </section>
  )
}
