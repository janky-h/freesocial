import { useEffect, useState } from 'react'
import {
  Download,
  ImagePlus,
  Layers,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Square
} from 'lucide-react'
import { Drawer } from './Drawer'
import { AccountName, DS } from './Identity'
import { Engines, JobCard, accountAutomated, useEngineReady } from './Social'
import { useBrowserStatus, browserLabel } from './browser'
import { channelFor, channelProblem } from '../../shared/channels'
import { agentFor } from '../../shared/agents'
import type { Output } from '../../shared/api'
import {
  brand,
  call,
  closeQueueComposer,
  exportDraft,
  go,
  notify,
  openQueueComposer,
  refresh,
  run,
  runBackground,
  set,
  state,
  t
} from './state'

type Summary = Output<'social.list'>

function mediaRequirement(media: string) {
  switch (media) {
    case 'video':
      return t('Requires 1 MP4 or MOV video', '需要 1 个 MP4 或 MOV 视频')
    case 'cover':
      return t('Requires 1 JPEG or PNG cover', '需要 1 张 JPEG 或 PNG 封面')
    case 'photos':
      return t('Requires 1–9 JPEG or PNG images', '需要 1–9 张 JPEG 或 PNG 图片')
    default:
      return t('Optional: ≤4 images or 1 video', '可选：≤4 张图片或 1 个视频')
  }
}

export function PrepareModal() {
  const { data, queueDraft, profile } = state()
  const browser = useBrowserStatus()
  const [title, setTitle] = useState(queueDraft.title)
  const [body, setBody] = useState(queueDraft.body)
  const [attachments, setAttachments] = useState<string[]>(queueDraft.attachments)
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>(queueDraft.accounts)
  const [overrides, setOverrides] = useState<Record<string, string>>({})
  const [mode, setMode] = useState<'publish' | 'draft'>('publish')
  const [engine, pickEngine] = useState(profile || data?.automationBinding?.engine || '')
  const [due, setDue] = useState('')
  const [permitted, setPermitted] = useState(false)
  const [assistOpen, setAssistOpen] = useState(false)
  const [assistPrompt, setAssistPrompt] = useState('')

  useEffect(() => {
    setPermitted(false)
  }, [selectedAccounts.join(','), engine, due, mode, title, body, attachments.join(',')])

  if (!queueDraft.open || !data) return null
  const readyEngine = useEngineReady(engine)
  const mediaList = data.media
  const selectedMimes = attachments.map((id) => mediaList.find((m) => m.id === id)?.mime || '')

  const chosenAccounts = data.accounts.filter((a) => selectedAccounts.includes(a.id))
  const automatedTargets = chosenAccounts.filter((a) => accountAutomated(a))
  const manualTargets = chosenAccounts.filter((a) => !accountAutomated(a))

  const validationIssues = automatedTargets.flatMap((a) => {
    const ch = channelFor(a.platform)
    const text = overrides[a.id] ?? body
    if (!ch) {
      const limit = a.platform === 'bluesky' ? 300 : 500
      if (!text.trim() || Array.from(text).length > limit)
        return [{ account: a, issue: t(`Body exceeds ${limit} chars`, `正文超过 ${limit} 字符`) }]
      if (attachments.length > 4) return [{ account: a, issue: t('Max 4 attachments', '最多 4 个附件') }]
      return []
    }
    if (mode === 'draft' && !ch.draft)
      return [{ account: a, issue: t('Platform draft save unsupported', '该平台不支持保存草稿') }]
    const problem = channelProblem(ch, text, title, selectedMimes)
    if (!problem) return []
    const label =
      problem === 'title'
        ? t(`Title required (≤${ch.title} chars)`, `需要标题（≤${ch.title} 字）`)
        : problem === 'body'
          ? t(`Body required (≤${ch.limit} chars)`, `需要正文（≤${ch.limit} 字）`)
          : mediaRequirement(ch.media)
    return [{ account: a, issue: label }]
  })

  const missingBrowser = automatedTargets.filter(
    (a) => !browser?.instances.some((inst) => inst.id === a.instance)
  )
  const canSubmitAutomated =
    automatedTargets.length > 0 &&
    !validationIssues.length &&
    !missingBrowser.length &&
    readyEngine &&
    permitted &&
    !!body.trim()

  function toggleAccount(id: string) {
    setSelectedAccounts((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  function toggleAsset(id: string) {
    setAttachments((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 12 ? [...prev, id] : prev
    )
  }

  async function importMedia() {
    await run(async () => {
      const asset = await call('media.import', { brand: brand() })
      if (asset) {
        await refresh()
        setAttachments((prev) => (prev.length < 12 ? [...prev, asset.id] : prev))
        notify(t('Media attached · ', '已附加素材 · ') + asset.name)
      }
    })
  }

  async function saveAndExport() {
    await run(async () => {
      if (!body.trim()) throw new Error('empty')
      const docId = crypto.randomUUID()
      const saved = await call('brief.save', {
        brand: brand(),
        id: docId,
        revision: 0,
        title,
        body,
        source: null,
        account: null,
        attachments,
        reminder: due ? new Date(due).getTime() : null
      })
      await refresh()
      const exported = await call('export.prepare', {
        brand: brand(),
        id: saved.id,
        revision: saved.revision
      })
      if (exported) {
        notify(t('Saved & exported · ', '已保存并导出 · ') + exported.name)
        closeQueueComposer()
      }
    })
  }

  async function saveOnly() {
    await run(async () => {
      if (!body.trim() && !title.trim()) throw new Error('empty')
      await call('brief.save', {
        brand: brand(),
        id: crypto.randomUUID(),
        revision: 0,
        title,
        body,
        source: null,
        account: null,
        attachments,
        reminder: due ? new Date(due).getTime() : null
      })
      await refresh()
      notify(t('Payload saved locally', '待发内容已保存到本机'))
      closeQueueComposer()
    })
  }

  async function approveBatch() {
    const targets = automatedTargets.map((a) => ({
      account: a.id,
      engine,
      instance: a.instance!,
      mode,
      due: due ? new Date(due).getTime() : null,
      ...(overrides[a.id] !== undefined ? { customBody: overrides[a.id] } : {})
    }))
    const snapshotDraft = { title, body, attachments, accounts: selectedAccounts }
    closeQueueComposer()
    await runBackground(async () => {
      try {
        const result = await call('delivery.approveBatch', {
          brand: brand(),
          title,
          body,
          attachments,
          audience: 'public',
          permitted: true,
          targets
        })
        await refresh()
        const okCount = result.jobs.filter((j) =>
          ['verified', 'drafted', 'scheduled'].includes(j.state)
        ).length
        const authCount = result.jobs.filter((j) => j.state === 'needs_user').length
        if (authCount > 0) {
          notify(
            t(
              `${authCount} job(s) paused for DSphere Browser sign-in.`,
              `${authCount} 个任务等待在 DSphere 浏览器中登录或验证。`
            ),
            true
          )
        } else {
          notify(
            t(
              `Batch processed: ${okCount}/${result.jobs.length} succeeded or scheduled.`,
              `批量任务已处理：${okCount}/${result.jobs.length} 成功或已计划。`
            )
          )
        }
      } catch (e) {
        openQueueComposer(snapshotDraft)
        throw e
      }
    })
  }

  return (
    <Drawer
      size="wide"
      title={t('Prepare & queue post', '准备并加入发布队列')}
      close={closeQueueComposer}
      focus="textarea[name=queueBody]"
      actions={
        <>
          <button
            type="button"
            className="ghost"
            disabled={!body.trim() && !title.trim()}
            onClick={saveOnly}
          >
            {t('Save payload', '暂存内容')}
          </button>
          <button type="button" disabled={!body.trim()} onClick={saveAndExport}>
            <Download />
            {t('Export package…', '导出内容包…')}
          </button>
          <button
            type="button"
            className="primary"
            disabled={!canSubmitAutomated}
            onClick={approveBatch}
          >
            <Send />
            {mode === 'draft'
              ? due
                ? t('Schedule platform draft…', '定时保存平台草稿…')
                : t('Save draft via DSphere…', '通过 DSphere 保存草稿…')
              : due
                ? t('Schedule batch…', '批准批量定时发布…')
                : t('Publish via DSphere…', '通过 DSphere 立即发布…')}
          </button>
        </>
      }
    >
      <div className="form queueComposer">
        <section className="card">
          <div className="row">
            <h3>{t('1 · Content & media payload', '1 · 待发内容与素材')}</h3>
            <span className="push" />
            <button type="button" className="sm" onClick={importMedia}>
              <ImagePlus />
              {t('Import media', '导入素材')}
            </button>
            <button type="button" className="sm ghost" onClick={() => setAssistOpen(!assistOpen)}>
              <Sparkles />
              {t('Caption assist', '文案微调')}
            </button>
          </div>
          <label>
            {t('Title (Xiaohongshu & Weixin)', '标题（小红书、微信公众号必填）')}
            <input
              name="queueTitle"
              maxLength={240}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('Optional title', '可选标题')}
            />
          </label>
          <label>
            {t('Post caption / body', '正文内容')}
            <textarea
              name="queueBody"
              rows={5}
              maxLength={250000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={t(
                'Paste finished copy to distribute across selected accounts…',
                '粘贴已准备好的内容，分发到所选社交账号…'
              )}
            />
          </label>
          <small>
            {Array.from(body).length} {t('characters', '字符')} · {attachments.length}{' '}
            {t('media attached', '个素材已附加')}
          </small>
          {mediaList.length > 0 && (
            <div className="chipRow">
              {mediaList.slice(0, 12).map((m) => {
                const on = attachments.includes(m.id)
                return (
                  <button
                    type="button"
                    className="sm"
                    key={m.id}
                    aria-pressed={on}
                    onClick={() => toggleAsset(m.id)}
                  >
                    <Paperclip />
                    <span>{m.name}</span>
                    <small>{(m.size / 1048576).toFixed(1)} MB</small>
                  </button>
                )
              })}
            </div>
          )}
          {assistOpen && (
            <div className="info">
              <small>
                {t(
                  'Ask the selected engine to adapt or shorten the caption above.',
                  '让所选引擎润色或缩短上方文案。'
                )}
              </small>
              <div className="row">
                <input
                  value={assistPrompt}
                  onChange={(e) => setAssistPrompt(e.target.value)}
                  placeholder={t(
                    'e.g. Shorten for Xiaohongshu with 3 hashtags',
                    '例如：精简为适合小红书的文案并加 3 个话题标签'
                  )}
                />
                <button
                  type="button"
                  className="sm primary"
                  disabled={!assistPrompt.trim() || !readyEngine}
                  onClick={() =>
                    run(async () => {
                      const prompt = assistPrompt + '\n\n' + title + '\n' + body
                      const reply = agentFor(engine)
                        ? await call('agent.write', { brand: brand(), engine, prompt })
                        : await call('profile.write', { brand: brand(), id: engine, prompt })
                      setBody(reply)
                      setAssistPrompt('')
                      setAssistOpen(false)
                      notify(t('Caption updated', '文案已更新'))
                    })
                  }
                >
                  {t('Apply', '应用')}
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="card">
          <div className="row">
            <h3>{t('2 · Target accounts', '2 · 目标账号（支持批量多选）')}</h3>
            <span className="push" />
            <button
              type="button"
              className="sm ghost"
              onClick={() => {
                closeQueueComposer()
                go('accounts')
              }}
            >
              {t('Manage accounts', '管理账号')}
            </button>
          </div>
          {!data.accounts.length ? (
            <small>
              {t(
                'Add or link an account first in Accounts.',
                '请先在“账号管理”中添加并关联 DSphere 账号。'
              )}
            </small>
          ) : (
            <div className="targetGrid">
              {data.accounts.map((a) => {
                const picked = selectedAccounts.includes(a.id)
                const auto = accountAutomated(a)
                const ch = channelFor(a.platform)
                const online = browser?.instances.some((inst) => inst.id === a.instance)
                return (
                  <div key={a.id} className={'targetCard' + (picked ? ' selected' : '')}>
                    <label className="row">
                      <input type="checkbox" checked={picked} onChange={() => toggleAccount(a.id)} />
                      <AccountName account={a} />
                      <span className="push" />
                      <span
                        className={'pill ' + (auto && online ? 'ok' : ch?.manual ? 'muted' : 'warn')}
                      >
                        {ch?.manual
                          ? t('Manual', '手动')
                          : !a.instance
                            ? t('Unbound', '未绑定')
                            : online
                              ? t('Ready', '就绪')
                              : t('Offline', '离线')}
                      </span>
                    </label>
                    {ch && !ch.manual && <small>{mediaRequirement(ch.media)}</small>}
                    {picked && auto && (
                      <details>
                        <summary>{t('Custom caption for this account', '为此账号单独调整文案')}</summary>
                        <textarea
                          rows={2}
                          value={overrides[a.id] ?? body}
                          onChange={(e) => setOverrides((prev) => ({ ...prev, [a.id]: e.target.value }))}
                        />
                      </details>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          {validationIssues.map(({ account, issue }) => (
            <strong key={account.id} className="alert" role="alert">
              {account.label}: {issue}
            </strong>
          ))}
          {missingBrowser.length > 0 && (
            <small className="alert">
              <DS />{' '}
              {t('Linked DSphere Browser instance is offline.', '关联的 DSphere 浏览器实例未连接。')} (
              {browserLabel(browser)})
            </small>
          )}
          {manualTargets.length > 0 && (
            <small>
              {t(
                'Manual-only or unbound accounts are excluded from automated dispatch; use Export package… for them.',
                '仅支持手动或未绑定 DSphere 的账号不会自动发布，可使用“导出内容包…”手动发布。'
              )}
            </small>
          )}
        </section>

        <section className="card">
          <h3>{t('3 · Delivery mode, engine & schedule', '3 · 执行方式、发布引擎与定时')}</h3>
          <div className="segmented" role="group">
            <button type="button" aria-pressed={mode === 'publish'} onClick={() => setMode('publish')}>
              <Send />
              {t('Publish publicly', '公开发布')}
            </button>
            <button type="button" aria-pressed={mode === 'draft'} onClick={() => setMode('draft')}>
              <Layers />
              {t('Save as platform draft', '保存为平台草稿')}
            </button>
          </div>
          <b>{t('Publishing engine', '发布引擎')}</b>
          <Engines
            id={engine}
            pick={(id) => {
              pickEngine(id)
              set({ profile: id })
            }}
          />
          <label>
            {t('Schedule time (leave blank to run now)', '定时发布时间（留空则立即执行）')}
            <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <label className="consent">
            <input
              type="checkbox"
              checked={permitted}
              onChange={(e) => setPermitted(e.target.checked)}
            />
            {t(
              'I have permission to automate the selected accounts and destinations through DSphere Browser.',
              '我已获准通过 DSphere 浏览器对所选账号和平台执行自动化操作。'
            )}
          </label>
        </section>
      </div>
    </Drawer>
  )
}

export function PublishQueue() {
  const { data, activeJobs, socialTick } = state()
  const [summary, setSummary] = useState<Summary>({ jobs: [], watches: [] })
  const [filter, setFilter] = useState<'all' | 'active' | 'attention' | 'done'>('all')

  async function reload() {
    const active = brand()
    const list = await call('social.list', { brand: active })
    if (brand() === active) setSummary(list)
  }

  useEffect(() => {
    void reload().catch(() => notify(t('Load failed', '加载失败'), true))
  }, [data?.active, socialTick])

  const filteredJobs = summary.jobs.filter((j) => {
    if (filter === 'active') return ['scheduled', 'preparing'].includes(j.state)
    if (filter === 'attention') return ['needs_user', 'uncertain', 'blocked'].includes(j.state)
    if (filter === 'done') return ['verified', 'drafted'].includes(j.state)
    return true
  })

  const rootDrafts = (data?.drafts || []).filter((d) => !d.source)

  return (
    <section className="view social">
      <div className="viewInner">
        <div className="heading">
          <div>
            <h1>{t('Publish Queue', '发布队列')}</h1>
            <small>
              {t(
                'Batch publishing, platform draft staging, and verified DSphere receipts',
                '批量发布、平台草稿暂存与 DSphere 核实回执'
              )}
            </small>
          </div>
          <button className="sm" onClick={() => void reload()}>
            <RefreshCw />
            {t('Refresh', '刷新')}
          </button>
          <button className="primary" onClick={() => openQueueComposer()}>
            <Plus />
            {t('Queue post', '新建发布任务')}
          </button>
        </div>

        {activeJobs.length > 0 && (
          <div className="activeBanner">
            <div className="row">
              <DS />
              <b>
                {t('Live DSphere queue', 'DSphere 实时执行队列')} · {activeJobs.length}
              </b>
            </div>
            {activeJobs.map((j) => {
              const acc = data?.accounts.find((a) => a.id === j.account)
              return (
                <div key={j.id} className="row">
                  {acc ? <AccountName account={acc} /> : <span>{j.account}</span>}
                  <span className="pill ok">
                    {j.stage === 'running' ? t('Running', '执行中') : t('Queued', '排队中')} · {j.kind}
                  </span>
                  <span className="push" />
                  <button className="sm" onClick={() => window.social.cancel(j.id)}>
                    <Square />
                    {t('Stop', '停止')}
                  </button>
                </div>
              )
            })}
          </div>
        )}

        <div className="segmented" role="group">
          {(
            [
              ['all', t('All jobs', '全部任务')],
              ['active', t('Active', '待发 / 执行中')],
              ['attention', t('Needs action', '需处理')],
              ['done', t('Completed', '已完成')]
            ] as const
          ).map(([k, label]) => (
            <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {label}
            </button>
          ))}
        </div>

        {filteredJobs.map((j) => (
          <JobCard key={j.id} j={j} reload={reload} />
        ))}

        {!filteredJobs.length && (
          <div className="empty">
            <DS />
            <h2>{t('No delivery jobs in this view', '当前筛选下暂无发布任务')}</h2>
            <p>
              {t(
                'Queue finished copy and media to dispatch across Xiaohongshu, Douyin, Weixin Official Accounts and other connected DSphere accounts.',
                '点击“新建发布任务”，导入素材与正文即可批量分发至小红书、抖音、微信公众号等已连接的 DSphere 账号。'
              )}
            </p>
            <button className="primary" onClick={() => openQueueComposer()}>
              <Plus />
              {t('Queue post', '新建发布任务')}
            </button>
          </div>
        )}

        {rootDrafts.length > 0 && (
          <details className="savedPayloads">
            <summary>
              {t('Saved payloads & manual export', '已暂存内容与手动导出')} ({rootDrafts.length})
            </summary>
            <div className="fields">
              {rootDrafts.slice(0, 15).map((d) => (
                <div key={d.id} className="listItem">
                  <div>
                    <b>{d.title || d.body.slice(0, 60) || t('Untitled payload', '未命名内容')}</b>
                    <small>
                      {' '}
                      · v{d.revision} · {d.attachments.length} {t('files', '个附件')}
                    </small>
                  </div>
                  <button
                    className="sm"
                    onClick={() =>
                      openQueueComposer({
                        title: d.title,
                        body: d.body,
                        attachments: d.attachments
                      })
                    }
                  >
                    <Send />
                    {t('Queue again', '再次发布')}
                  </button>
                  <button className="sm ghost" onClick={() => exportDraft(d.id)}>
                    <Download />
                    {t('Export', '导出')}
                  </button>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </section>
  )
}
