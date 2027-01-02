import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Send,
  Square,
  Trash2
} from 'lucide-react'
import { ConfirmDialog } from './ConfirmDialog'
import { Drawer } from './Drawer'
import { AccountName, DS } from './Identity'
import { AccountMultiCombobox, ArtifactMultiCombobox, ContentCombobox, CoverCombobox } from './Combobox'
import { buildSessionArtifacts, defaultPublishArtifactIds } from './artifacts'
import { Engines, Identity, JobCard, accountAutomated, useEngineReady } from './Social'
import { useBrowserStatus, browserLabel } from './browser'
import { channelFor, channelProblem } from '../../shared/channels'
import {
  bestCoverForPlatform,
  coverPresetFor,
  coverRatioMatches,
  primaryCoverPreset
} from '../../shared/covers'
import type { Output } from '../../shared/api'
import {
  brand,
  call,
  closeQueueComposer,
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
type ChatList = Output<'content.chatList'>
type ChatDetail = Output<'content.chatRead'>

const PUBLISHABLE_MEDIA_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'video/webm'
])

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
  const [sessionId, setSessionId] = useState(queueDraft.sessionId)
  const [chatList, setChatList] = useState<ChatList>([])
  const [selectedChat, setSelectedChat] = useState<ChatDetail | null>(null)
  const [selectedArtifacts, setSelectedArtifacts] = useState<string[]>(queueDraft.artifactIds ?? [])
  const [accountCovers, setAccountCovers] = useState<Record<string, string>>({})
  const [activeCoverTab, setActiveCoverTab] = useState('')
  const [docError, setDocError] = useState(false)
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>(queueDraft.accounts)
  const [mode, setMode] = useState<'publish' | 'draft'>('publish')
  const [engine, pickEngine] = useState(profile || data?.automationBinding?.engine || '')
  const [due, setDue] = useState('')
  const [permitted, setPermitted] = useState(false)

  useEffect(() => {
    if (!queueDraft.open || !data?.active) return
    let active = true
    void call('content.chatList', { brand: data.active })
      .then((chatsRes) => {
        if (!active) return
        setChatList(chatsRes)
        if (!sessionId) {
          const firstChat = chatsRes.find((s) => s.messageCount > 0 || s.fileCount > 0)
          if (firstChat) setSessionId(firstChat.id)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [queueDraft.open, data?.active])

  useEffect(() => {
    if (!queueDraft.open || !data?.active || !sessionId) {
      setSelectedChat(null)
      setDocError(false)
      return
    }
    let active = true
    setDocError(false)
    void call('content.chatRead', { brand: data.active, id: sessionId })
      .then((chat) => {
        if (!active) return
        setSelectedChat(chat)
        const items = buildSessionArtifacts(chat, data.locale || 'en', t)
        const validIds = new Set(items.map((a) => a.id))
        const prefilled =
          sessionId === queueDraft.sessionId && queueDraft.artifactIds?.length
            ? queueDraft.artifactIds.filter((id) => validIds.has(id))
            : []
        setSelectedArtifacts(prefilled.length ? prefilled : defaultPublishArtifactIds(items))
      })
      .catch(() => {
        if (active) {
          setSelectedChat(null)
          setSelectedArtifacts([])
          setDocError(true)
        }
      })
    return () => {
      active = false
    }
  }, [queueDraft.open, data?.active, sessionId])

  useEffect(() => {
    setPermitted(false)
  }, [
    selectedAccounts.join(','),
    selectedArtifacts.join(','),
    JSON.stringify(accountCovers),
    engine,
    due,
    mode,
    sessionId
  ])

  const sessionArtifacts = useMemo(
    () => buildSessionArtifacts(selectedChat, data?.locale || 'en', t),
    [selectedChat, data?.locale]
  )

  useEffect(() => {
    if (!selectedChat || !data) {
      setAccountCovers({})
      return
    }
    const validCoverIds = new Set(selectedChat.covers.map((c) => c.id))
    setAccountCovers((prev) => {
      const next: Record<string, string> = {}
      for (const accId of selectedAccounts) {
        const acc = data.accounts.find((a) => a.id === accId)
        if (!acc) continue
        if (prev[accId] !== undefined && (prev[accId] === '' || validCoverIds.has(prev[accId]))) {
          next[accId] = prev[accId]
        } else {
          next[accId] = bestCoverForPlatform(acc.platform, selectedChat.covers)?.id ?? ''
        }
      }
      return next
    })
  }, [selectedChat, selectedAccounts.join(','), data?.accounts])

  if (!queueDraft.open || !data) return null
  const localeKey: 'en' | 'zh-CN' = data.locale === 'zh-CN' ? 'zh-CN' : 'en'
  const readyEngine = useEngineReady(engine)
  const selectedArtifactSet = new Set(selectedArtifacts)
  const chosenArtifacts = sessionArtifacts.filter((a) => selectedArtifactSet.has(a.id))
  const sessionMediaMimes = chosenArtifacts
    .map((a) => a.file)
    .filter((f): f is NonNullable<typeof f> => !!f && PUBLISHABLE_MEDIA_MIMES.has(f.mime))
    .map((f) => f.mime)
  const sessionCovers = selectedChat?.covers ?? []

  const chosenAccounts = data.accounts.filter((a) => selectedAccounts.includes(a.id))
  const automatedTargets = chosenAccounts.filter((a) => accountAutomated(a))
  const manualTargets = chosenAccounts.filter((a) => !accountAutomated(a))

  const effectiveMimesForAccount = (accountId: string, platform: string) => {
    const ch = channelFor(platform)
    const cover = sessionCovers.find((c) => c.id === accountCovers[accountId])
    if (cover && PUBLISHABLE_MEDIA_MIMES.has(cover.mime)) {
      if (ch?.media === 'cover') return [cover.mime]
      if (ch?.media === 'video') {
        const videos = sessionMediaMimes.filter((m) => m.startsWith('video/'))
        return videos.length ? videos : []
      }
      return [cover.mime, ...sessionMediaMimes]
    }
    return sessionMediaMimes
  }

  const validationIssues = automatedTargets.flatMap((a) => {
    const ch = channelFor(a.platform)
    const mimes = effectiveMimesForAccount(a.id, a.platform)
    if (!ch) {
      if (mimes.length > 4) return [{ account: a, issue: t('Max 4 attachments', '最多 4 个附件') }]
      return []
    }
    if (mode === 'draft' && !ch.draft)
      return [{ account: a, issue: t('Platform draft save unsupported', '该平台不支持保存草稿') }]
    if (!mimes.length) return []
    const problem = channelProblem(ch, 'ok', ch.title ? 'ok' : '', mimes)
    if (!problem) return []
    return [{ account: a, issue: mediaRequirement(ch.media) }]
  })

  const mediaHints = automatedTargets.flatMap((a) => {
    const ch = channelFor(a.platform)
    const mimes = effectiveMimesForAccount(a.id, a.platform)
    if (!ch || mimes.length > 0) return []
    const problem = channelProblem(ch, 'ok', ch.title ? 'ok' : '', [])
    if (!problem) return []
    return [{ account: a, hint: mediaRequirement(ch.media) }]
  })

  const missingBrowser = automatedTargets.filter(
    (a) => !browser?.instances.some((inst) => inst.id === a.instance)
  )
  const contentReady =
    !docError &&
    !!sessionId &&
    !!selectedChat &&
    (selectedChat.messages.length > 0 || selectedChat.files.length > 0) &&
    (sessionArtifacts.length === 0 || selectedArtifacts.length > 0)

  const canSubmitAutomated =
    automatedTargets.length > 0 &&
    !validationIssues.length &&
    !missingBrowser.length &&
    readyEngine &&
    permitted &&
    contentReady

  async function approveBatch() {
    if (!sessionId) return
    const targets = automatedTargets.map((a) => ({
      account: a.id,
      engine,
      instance: a.instance!,
      mode,
      due: due ? new Date(due).getTime() : null,
      ...(accountCovers[a.id] ? { coverId: accountCovers[a.id] } : {})
    }))
    const snapshotDraft = {
      sessionId,
      artifactIds: selectedArtifacts,
      accounts: selectedAccounts
    }
    closeQueueComposer()
    await runBackground(async () => {
      try {
        const result = await call('delivery.approveBatch', {
          brand: brand(),
          sessionId,
          ...(selectedArtifacts.length ? { artifactIds: selectedArtifacts } : {}),
          attachments: [],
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
      focus="button[role=combobox]"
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
          <h3>{t('1 · Content session & artifacts', '1 · 选择对话内容与产物')}</h3>
          <ContentCombobox sessions={chatList} value={sessionId} onChange={setSessionId} />
          {selectedChat && sessionArtifacts.length > 0 && (
            <ArtifactMultiCombobox
              artifacts={sessionArtifacts}
              values={selectedArtifacts}
              onChange={setSelectedArtifacts}
            />
          )}
          {selectedChat && sessionArtifacts.length > 0 && selectedArtifacts.length === 0 && (
            <strong className="alert" role="alert">
              {t(
                'Select at least one conversation artifact to publish.',
                '请至少选择一个会话产物用于发布。'
              )}
            </strong>
          )}
          {docError && (
            <strong className="alert" role="alert">
              {t(
                'Could not read the selected content session. Refresh Content library.',
                '无法读取所选对话内容，请刷新内容库。'
              )}
            </strong>
          )}
          {selectedChat && (
            <div className="contentCompactPreview">
              <div className="row">
                <b>{selectedChat.session.title}</b>
                <span className="push" />
                <small>
                  {chosenArtifacts.length}/{sessionArtifacts.length} {t('artifacts', '个产物')} ·{' '}
                  {selectedChat.messages.length} {t('msgs', '条消息')}
                  {selectedChat.files.length > 0
                    ? ` · ${selectedChat.files.length} ${t('files', '个文件')}`
                    : ''}
                  {sessionCovers.length > 0 ? ` · ${sessionCovers.length} ${t('covers', '张封面')}` : ''}
                </small>
              </div>
              {sessionCovers.length > 0 && automatedTargets.length === 0 && (
                <div
                  className="queueCoverStrip"
                  aria-label={t('Session covers preview', '会话封面预览')}
                >
                  {sessionCovers.map((cv) => {
                    const preset = coverPresetFor(cv.presetId)
                    return (
                      <div key={cv.id} className="queueCoverStripItem">
                        {cv.previewUrl && (
                          <img src={cv.previewUrl} alt={cv.name} className="queueCoverStripThumb" />
                        )}
                        <small>
                          {preset ? preset.name[localeKey] : cv.name} ·{' '}
                          {cv.width > 0
                            ? `${cv.width}×${cv.height}`
                            : preset
                              ? `${preset.width}×${preset.height}`
                              : ''}
                        </small>
                      </div>
                    )
                  })}
                </div>
              )}
              {selectedChat.session.excerpt && <p>{selectedChat.session.excerpt}</p>}
              <small>
                {t(
                  'Selected conversation artifacts and media will be sent to your linked publishing agent to adapt for each selected platform.',
                  '所选会话产物与媒体文件将传给发布智能体，按各平台规则自动适配并发布。'
                )}
              </small>
            </div>
          )}
          {!chatList.some((c) => c.messageCount > 0 || c.fileCount > 0) && (
            <small>
              {t('Start a chat session in Content first.', '请先在“内容库”中新建对话内容。')}
            </small>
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
          {validationIssues.map(({ account, issue }) => (
            <strong key={account.id} className="alert" role="alert">
              {account.label}: {issue}
            </strong>
          ))}
          {mediaHints.map(({ account, hint }) => (
            <small key={account.id}>
              {account.label}: {hint} ·{' '}
              {t(
                'no local media in Markdown — linked agent / platform editor will handle it',
                '文档中无本地图片，将由智能体或平台编辑器处理'
              )}
            </small>
          ))}
          {selectedChat &&
            automatedTargets.length > 0 &&
            (() => {
              const activeAccount =
                automatedTargets.find((a) => a.id === activeCoverTab) ?? automatedTargets[0]
              const targetPreset = primaryCoverPreset(activeAccount.platform)
              const chosenId = accountCovers[activeAccount.id] || ''
              const chosenCover = sessionCovers.find((c) => c.id === chosenId) || null
              const ratioMatches = chosenCover
                ? coverRatioMatches(
                    chosenCover.width || coverPresetFor(chosenCover.presetId)?.width || 0,
                    chosenCover.height || coverPresetFor(chosenCover.presetId)?.height || 0,
                    targetPreset.width,
                    targetPreset.height
                  )
                : true
              return (
                <div
                  className="queuePlatformCovers"
                  aria-label={t('Platform cover previews', '平台封面预览')}
                >
                  <div className="row">
                    <b>{t('Platform covers & resolution preview', '各平台封面与分辨率预览')}</b>
                    <span className="push" />
                    <small>
                      {sessionCovers.length} {t('available in session', '张会话封面可用')}
                    </small>
                  </div>
                  <div className="queueCoverTabsCard">
                    <div
                      className="queueCoverTabBar"
                      role="tablist"
                      aria-label={t('Selected target account previews', '已选目标账号封面预览')}
                    >
                      {automatedTargets.map((a) => {
                        const aPreset = primaryCoverPreset(a.platform)
                        const aCover = sessionCovers.find((c) => c.id === (accountCovers[a.id] || ''))
                        const aOk = aCover
                          ? coverRatioMatches(
                              aCover.width || coverPresetFor(aCover.presetId)?.width || 0,
                              aCover.height || coverPresetFor(aCover.presetId)?.height || 0,
                              aPreset.width,
                              aPreset.height
                            )
                          : null
                        const isActive = a.id === activeAccount.id
                        return (
                          <button
                            key={a.id}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            className={'queueCoverTab' + (isActive ? ' active' : '')}
                            onClick={() => setActiveCoverTab(a.id)}
                          >
                            <AccountName account={a} />
                            {aOk !== null && (
                              <span className={'dot ' + (aOk ? 'online' : 'warn')} aria-hidden />
                            )}
                          </button>
                        )
                      })}
                    </div>
                    <div key={activeAccount.id} role="tabpanel" className="queuePlatformCoverRow inTabs">
                      <div className="queuePlatformCoverInfo">
                        <div className="row">
                          <AccountName account={activeAccount} />
                          <span className="push" />
                          <small>
                            {t('Target', '建议')}: {targetPreset.width}×{targetPreset.height} (
                            {targetPreset.ratio})
                          </small>
                        </div>
                        <CoverCombobox
                          covers={sessionCovers}
                          platform={activeAccount.platform}
                          value={chosenId}
                          onChange={(coverId) =>
                            setAccountCovers((prev) => ({ ...prev, [activeAccount.id]: coverId }))
                          }
                          ariaLabel={`${activeAccount.label} ${t('cover', '封面')}`}
                        />
                        {chosenCover && (
                          <div className="row">
                            <span className={'pill ' + (ratioMatches ? 'ok' : 'warn')}>
                              {ratioMatches
                                ? t(`Matches ${targetPreset.ratio}`, `匹配 ${targetPreset.ratio}`)
                                : t(
                                    `Ratio differs · target ${targetPreset.width}×${targetPreset.height}`,
                                    `比例不一致 · 建议 ${targetPreset.width}×${targetPreset.height}`
                                  )}
                            </span>
                            <small className="queueCoverFileName">
                              {chosenCover.width > 0 ? `${chosenCover.width}×${chosenCover.height}` : ''}{' '}
                              · {chosenCover.name}
                            </small>
                          </div>
                        )}
                      </div>
                      {chosenCover?.previewUrl && (
                        <div
                          className="queueCoverFrame"
                          style={{ aspectRatio: `${targetPreset.width} / ${targetPreset.height}` }}
                        >
                          <img
                            src={chosenCover.previewUrl}
                            alt={chosenCover.name}
                            className="queueCoverImg"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )
            })()}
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
  const [confirmDelete, setConfirmDelete] = useState(false)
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
          {!live && (job.state === 'blocked' || job.state === 'cancelled') && (
            <button type="button" onClick={() => setConfirmDelete(true)}>
              <Trash2 />
              {t('Delete job', '删除任务')}
            </button>
          )}
        </>
      }
    >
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
              await call('delivery.delete', { brand: brand(), id: job.id })
              setConfirmDelete(false)
              close()
              await reload()
              notify(t('Job deleted', '已删除任务'))
            })
          }
        />
      )}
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
                'Pick a content chat session to dispatch across Xiaohongshu, Douyin, Weixin Official Accounts and other connected DSphere accounts.',
                '从“内容库”选择对话内容，即可通过已绑定的智能体批量分发至小红书、抖音、微信公众号等已连接的 DSphere 账号。'
              )}
            </p>
            <button className="primary" onClick={() => openQueueComposer()}>
              <Plus />
              {t('Queue post', '新建发布任务')}
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
