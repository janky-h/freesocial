import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ImagePlus,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Square
} from 'lucide-react'
import { Drawer } from './Drawer'
import { AccountName, DS } from './Identity'
import { AccountMultiCombobox, MediaMultiCombobox } from './Combobox'
import { Engines, Identity, JobCard, accountAutomated, useEngineReady } from './Social'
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
        <button type="button" className="primary" disabled={!canSubmitAutomated} onClick={approveBatch}>
          <Send />
          {mode === 'draft'
            ? due
              ? t('Schedule platform draft…', '定时保存平台草稿…')
              : t('Save draft via DSphere…', '通过 DSphere 保存草稿…')
            : due
              ? t('Schedule batch…', '批准批量定时发布…')
              : t('Publish via DSphere…', '通过 DSphere 立即发布…')}
        </button>
      }
    >
      <div className="form queueComposer">
        <section className="formSection">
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
            {t('Title', '标题')}
            <input
              name="queueTitle"
              maxLength={240}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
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
            <MediaMultiCombobox assets={mediaList} values={attachments} onChange={setAttachments} />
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

        <section className="formSection">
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
            <AccountMultiCombobox
              accounts={data.accounts}
              values={selectedAccounts}
              onChange={setSelectedAccounts}
              onlineInstances={(browser?.instances ?? []).map((inst) => inst.id)}
              isAutomated={accountAutomated}
            />
          )}
          {automatedTargets.length > 0 && (
            <details>
              <summary>
                {t(
                  `Per-account caption overrides (${automatedTargets.length})`,
                  `按账号自定义文案（${automatedTargets.length}）`
                )}
              </summary>
              <div className="fields" style={{ paddingTop: 10 }}>
                {automatedTargets.map((a) => (
                  <label key={a.id}>
                    <AccountName account={a} />
                    <textarea
                      rows={2}
                      value={overrides[a.id] ?? body}
                      onChange={(e) => setOverrides((prev) => ({ ...prev, [a.id]: e.target.value }))}
                    />
                  </label>
                ))}
              </div>
            </details>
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
                'Manual-only and unbound accounts won’t be included in this delivery.',
                '本次任务不包含仅支持手动发布或未绑定 DSphere 的账号。'
              )}
            </small>
          )}
        </section>

        <section className="formSection">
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
            <input
              type="datetime-local"
              name="queueSchedule"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              onClick={(e) => {
                const input = e.currentTarget
                if (!input.showPicker || navigator.userActivation?.isActive === false) return
                e.preventDefault()
                input.showPicker()
              }}
            />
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

function errorHint(code: string | null) {
  switch (code) {
    case 'needs-auth':
      return t(
        'Sign-in or verification is required in DSphere Browser. Complete it on the open browser tab, then resume if paused.',
        '需要在 DSphere 浏览器中完成登录或安全验证。请在已打开的浏览器标签页完成登录，若已暂停可点击继续。'
      )
    case 'denied':
      return t(
        'Stopped safely because the page destination, account ownership, or visibility check did not match the approved target.',
        '因目标页面地址、账号归属或可见性校验与授权不一致，已安全停止。'
      )
    case 'connection':
      return t(
        'Could not reach DSphere Browser or the selected local agent/model. Verify both are online.',
        '无法连接到 DSphere 浏览器或所选智能体/模型，请检查运行状态。'
      )
    case 'unsupported':
      return t(
        'The platform composer or required upload/editor control was not detected on the current page.',
        '当前页面未检测到平台发布编辑器或所需的上传/输入控件。'
      )
    case 'stale':
      return t(
        'The draft, schedule time, or account binding changed before dispatch.',
        '内容版本、计划时间或账号绑定在执行前已发生变更。'
      )
    case 'canceled':
      return t('Stopped by operator request.', '已由操作员手动停止。')
    default:
      return code
        ? t(`Stopped with status code: ${code}`, `停止原因代码：${code}`)
        : t(
            'Stopped safely before submission. Check account binding, media requirements and engine.',
            '已在提交前安全停止。请核查账号绑定、素材要求与所选引擎。'
          )
  }
}

function JobProgressDrawer({
  job,
  reload,
  close
}: {
  job: Summary['jobs'][number]
  reload: () => Promise<void>
  close: () => void
}) {
  const { data, activeJobs } = state()
  const [verifyOpen, setVerifyOpen] = useState(false)
  const [verifyUrl, setVerifyUrl] = useState('')
  const account = data?.accounts.find((a) => a.id === job.account)
  const live = activeJobs.find((a) => a.id === job.id)
  const steps = live?.steps?.length ? live.steps : job.progress || []
  const localeStr = data?.locale || 'en'
  const fmt = (ms: number) => new Date(ms).toLocaleTimeString(localeStr)

  const effectiveState = live
    ? live.stage === 'waiting-auth'
      ? 'waiting_auth'
      : live.stage === 'queued'
        ? 'queued'
        : 'running'
    : job.state

  const stateLabels: Record<string, string> = {
    queued: t('Queued in DSphere', 'DSphere 排队中'),
    running: t('Running in DSphere Browser', '正在 DSphere 浏览器执行'),
    waiting_auth: t('Waiting for sign-in', '等待登录验证'),
    scheduled: t('Scheduled', '已计划'),
    preparing: t('Preparing', '准备中'),
    needs_user: t('Sign-in required', '需要登录验证'),
    drafted: t('Saved as draft', '已保存草稿'),
    verified: t('Published & verified', '已发布并核实'),
    uncertain: t('Unconfirmed · verify URL', '结果未知 · 需核实网址'),
    blocked: t('Blocked before submission', '提交前已阻止'),
    cancelled: t('Canceled', '已取消')
  }

  return (
    <Drawer
      title={t('Publishing progress', '发布进度')}
      close={close}
      actions={
        <>
          {live && (
            <button type="button" onClick={() => window.social.cancel(job.id)}>
              <Square />
              {live.stage === 'waiting-auth' ? t('Stop waiting', '停止等待') : t('Stop job', '停止任务')}
            </button>
          )}
          {!live && job.state === 'needs_user' && (
            <button
              type="button"
              className="primary"
              onClick={() =>
                runBackground(async () => {
                  await call('delivery.resume', { brand: brand(), id: job.id })
                  await reload()
                  notify(t('Delivery resumed', '已继续执行发布'))
                })
              }
            >
              <Play />
              {t('Resume in DSphere', '继续执行')}
            </button>
          )}
          {!live && ['scheduled', 'preparing', 'needs_user'].includes(job.state) && (
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  await call('delivery.cancel', { brand: brand(), id: job.id })
                  await reload()
                })
              }
            >
              {t('Cancel job', '取消任务')}
            </button>
          )}
        </>
      }
    >
      <div className="form">
        <div className="formSection">
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {account ? <AccountName account={account} /> : <b>{job.account}</b>}
            <Identity id={job.engine} />
            <span className="push" />
            <span
              className={
                'pill ' +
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
              {stateLabels[effectiveState] || effectiveState}
            </span>
          </div>
          <small>
            {job.mode === 'draft' ? t('Save as draft', '保存草稿') : t('Public publish', '公开发布')} · v
            {job.revision} · {new Date(job.attempt || job.due).toLocaleString(localeStr)}
          </small>
        </div>

        {(live?.stage === 'waiting-auth' || job.state === 'needs_user') && (
          <div className="authWaitBanner" role="status">
            <div className="row">
              <AlertTriangle />
              <b>
                {live?.stage === 'waiting-auth'
                  ? t('Waiting for sign-in in DSphere Browser', '正在等待您在 DSphere 浏览器登录')
                  : t('Sign-in required in DSphere Browser', '需要在 DSphere 浏览器中完成登录')}
              </b>
            </div>
            <p>
              {live?.stage === 'waiting-auth'
                ? t(
                    'This job has NOT been terminated. Complete the sign-in or QR verification on the open tab in DSphere Browser — publishing will resume automatically.',
                    '任务未被终止。请直接在 DSphere 浏览器已打开的标签页中扫码或登录，完成后将自动继续执行发布。'
                  )
                : t(
                    'The sign-in tab was kept open in DSphere Browser. Finish signing in there, then click Resume in DSphere below.',
                    'DSphere 浏览器已保留登录页面。完成登录后点击下方“继续执行”即可恢复发布。'
                  )}
            </p>
            {live?.url && <small>{live.url}</small>}
          </div>
        )}

        {!live && job.state === 'blocked' && (
          <div className="authWaitBanner" role="alert">
            <div className="row">
              <AlertTriangle />
              <b>{t('Stopped before submission', '已在提交前安全停止')}</b>
            </div>
            <p>{errorHint(job.error)}</p>
          </div>
        )}

        <div className="formSection">
          <h3>{t('Execution timeline', '执行进度')}</h3>
          {steps.length > 0 ? (
            <ol className="timeline">
              {steps.map((s) => (
                <li key={s.key} className={'timelineItem ' + s.status}>
                  <span className="timelineIcon" aria-hidden>
                    {s.status === 'done' ? (
                      <CheckCircle2 />
                    ) : s.status === 'running' ? (
                      <Loader2 className="spin" />
                    ) : s.status === 'waiting-auth' ? (
                      <Clock />
                    ) : (
                      <AlertTriangle />
                    )}
                  </span>
                  <div className="timelineBody">
                    <div className="row">
                      <span>{s.label}</span>
                      <span className="push" />
                      <small>{fmt(s.at)}</small>
                    </div>
                    {s.detail && <small className="timelineDetail">{s.detail}</small>}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <small>
              {job.state === 'scheduled'
                ? t(
                    'Queued for scheduled dispatch. Timeline steps will appear as DSphere Browser runs.',
                    '已加入调度队列，DSphere 浏览器开始执行后将实时显示每一步进度。'
                  )
                : t('No step trace recorded for this job.', '此任务暂无详细步骤记录。')}
            </small>
          )}
        </div>

        {job.reference && (
          <div className="formSection">
            <h3>{t('Verified destination', '已核实地址')}</h3>
            <div className="urlRow">
              <span title={job.reference}>{job.reference}</span>
              <button
                className="sm ghost"
                type="button"
                onClick={() =>
                  run(async () => {
                    await navigator.clipboard.writeText(job.reference!)
                    notify(t('URL copied', '已复制网址'))
                  })
                }
              >
                <Copy />
                {t('Copy', '复制')}
              </button>
            </div>
          </div>
        )}

        {job.state === 'uncertain' && (
          <div className="formSection">
            <h3>{t('Reconcile unconfirmed publish', '核查未知发布结果')}</h3>
            {!verifyOpen ? (
              <button
                type="button"
                className="sm"
                onClick={() => {
                  setVerifyUrl('')
                  setVerifyOpen(true)
                }}
              >
                {t('Verify published URL…', '核查已发布网址…')}
              </button>
            ) : (
              <div className="row">
                <input
                  type="url"
                  placeholder="https://"
                  value={verifyUrl}
                  onChange={(e) => setVerifyUrl(e.target.value)}
                />
                <button
                  type="button"
                  className="primary sm"
                  disabled={!verifyUrl.trim()}
                  onClick={() =>
                    runBackground(async () => {
                      await call('delivery.verify', { brand: brand(), id: job.id, url: verifyUrl })
                      setVerifyOpen(false)
                      await reload()
                      notify(t('Post verified', '已核实发布结果'))
                    })
                  }
                >
                  {t('Verify only', '仅核查')}
                </button>
              </div>
            )}
          </div>
        )}

        {(job.docTitle || job.docBody) && (
          <div className="formSection">
            <h3>
              {t('Payload snapshot', '发布内容预览')}
              {job.attachmentCount ? ` · ${job.attachmentCount} ${t('media', '个素材')}` : ''}
            </h3>
            {job.docTitle && <b>{job.docTitle}</b>}
            {job.docBody && <p className="commentBody">{job.docBody}</p>}
          </div>
        )}
      </div>
    </Drawer>
  )
}

export function PublishQueue() {
  const { data, activeJobs, socialTick } = state()
  const [summary, setSummary] = useState<Summary>({ jobs: [], watches: [] })
  const [filter, setFilter] = useState<'all' | 'active' | 'attention' | 'done'>('all')
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)

  async function reload() {
    const active = brand()
    const list = await call('social.list', { brand: active })
    if (brand() === active) setSummary(list)
  }

  useEffect(() => {
    void reload().catch(() => notify(t('Load failed', '加载失败'), true))
  }, [data?.active, socialTick])

  useEffect(() => {
    if (!selectedJobId && activeJobs.length > 0 && activeJobs[0].brand === data?.active) {
      setSelectedJobId(activeJobs[0].id)
    }
  }, [activeJobs.map((j) => j.id).join(','), data?.active])

  const selectedJob = selectedJobId ? summary.jobs.find((j) => j.id === selectedJobId) || null : null

  const filteredJobs = summary.jobs.filter((j) => {
    const live = activeJobs.some((a) => a.id === j.id)
    if (filter === 'active') return live || ['scheduled', 'preparing'].includes(j.state)
    if (filter === 'attention')
      return (
        ['needs_user', 'uncertain', 'blocked'].includes(j.state) ||
        activeJobs.some((a) => a.id === j.id && a.stage === 'waiting-auth')
      )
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
                <div
                  key={j.id}
                  className="row activeBannerRow"
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedJobId(j.id)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedJobId(j.id)
                    }
                  }}
                >
                  {acc ? <AccountName account={acc} /> : <span>{j.account}</span>}
                  <span className={'pill ' + (j.stage === 'waiting-auth' ? 'warn' : 'ok')}>
                    {j.stage === 'waiting-auth'
                      ? t('Waiting for sign-in', '等待登录')
                      : j.stage === 'running'
                        ? t('Running', '执行中')
                        : t('Queued', '排队中')}{' '}
                    · {j.kind}
                  </span>
                  {j.step && <small>{j.step}</small>}
                  <span className="push" />
                  <button
                    className="sm ghost"
                    onClick={(e) => {
                      e.stopPropagation()
                      window.social.cancel(j.id)
                    }}
                  >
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
          <JobCard key={j.id} j={j} reload={reload} onInspect={setSelectedJobId} />
        ))}

        {selectedJob && (
          <JobProgressDrawer job={selectedJob} reload={reload} close={() => setSelectedJobId(null)} />
        )}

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
