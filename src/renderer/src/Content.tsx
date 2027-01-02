import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  Code2,
  Download,
  ExternalLink,
  Eye,
  File,
  FileText,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import type { Output } from '../../shared/api'
import {
  buildSessionArtifacts,
  formatArtifactSize,
  type ChatDetail,
  type SessionFileItem
} from './artifacts'
import { ConfirmDialog } from './ConfirmDialog'
import { Drawer } from './Drawer'
import { MarkdownView } from './MarkdownView'
import { CoverPresetCombobox } from './Combobox'
import { ChatEngineMenu } from './ChatEngineMenu'
import { useChatChoice } from './chatChoice'
import { LocalModel } from './Identity'
import { coverPresetFor, coverRatioMatches, inferCoverPreset } from '../../shared/covers'
import { Identity, useEngineReady } from './Social'
import { Campaigns } from './Campaigns'
import { VideoStudio } from './VideoStudio'
import { AssetsHub } from './AssetsHub'
import { brand, call, errorText, notify, openQueueComposer, refresh, run, set, state, t } from './state'

type ChatSummary = Output<'content.chatList'>[number]

export function ContentLibrary() {
  const { data, socialTick, profile, contentTab } = state()
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [query, setQuery] = useState('')
  const [activeChatId, setActiveChatId] = useState<string | 'new' | null>(null)
  const [deletingChat, setDeletingChat] = useState<ChatSummary | null>(null)

  async function reloadAll() {
    const active = brand()
    const chatsRes = await call('content.chatList', { brand: active })
    if (brand() !== active) return
    setChats(chatsRes)
  }

  useEffect(() => {
    void reloadAll().catch(() => notify(t('Failed to load content sessions', '加载内容会话失败'), true))
  }, [data?.active, socialTick])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return chats
    return chats.filter((c) =>
      [c.title, c.excerpt, c.engine, c.model || ''].join(' ').toLowerCase().includes(q)
    )
  }, [chats, query])

  if (activeChatId !== null) {
    return (
      <ContentChatWorkspace
        sessionId={activeChatId === 'new' ? null : activeChatId}
        defaultEngine={profile || data?.automationBinding?.engine || ''}
        onSessionCreated={(id) => {
          setActiveChatId(id)
          void reloadAll()
        }}
        onUpdated={() => void reloadAll()}
        onBack={() => {
          setActiveChatId(null)
          void reloadAll()
        }}
      />
    )
  }

  const localeStr = data?.locale || 'en'

  return (
    <section className="view">
      <div className="viewInner">
        <div className="row" style={{ marginBottom: 4 }}>
          <div
            className="segmented"
            role="tablist"
            aria-label={t('Content workspace views', '内容库视图')}
          >
            <button
              type="button"
              aria-pressed={contentTab === 'chats'}
              onClick={() => set({ contentTab: 'chats' })}
            >
              {t('Chat sessions', '对话会话')} ({chats.length})
            </button>
            <button
              type="button"
              aria-pressed={contentTab === 'campaigns'}
              onClick={() => set({ contentTab: 'campaigns' })}
            >
              {t('Campaigns 1→N', '内容企划 1→N')}
            </button>
            <button
              type="button"
              aria-pressed={contentTab === 'assets'}
              onClick={() => set({ contentTab: 'assets' })}
            >
              {t('Assets & Packagers', '素材与原生排版')}
            </button>
            <button
              type="button"
              aria-pressed={contentTab === 'video'}
              onClick={() => set({ contentTab: 'video' })}
            >
              {t('Video Studio', '视频创作')}
            </button>
          </div>
        </div>

        {contentTab === 'campaigns' ? (
          <Campaigns />
        ) : contentTab === 'video' ? (
          <VideoStudio key={data?.active} />
        ) : contentTab === 'assets' ? (
          <AssetsHub />
        ) : (
          <>
            <div className="heading">
              <div>
                <h1>{t('Content', '内容库')}</h1>
                <small>
                  {chats.length}{' '}
                  {t(
                    'content chat sessions · Each session keeps its context and attached files in its own folder on disk',
                    '个对话内容 · 每个对话会话在本地磁盘拥有独立目录保存上下文与附加文件'
                  )}
                </small>
              </div>
              <button className="sm" onClick={() => void reloadAll()}>
                <RefreshCw />
                {t('Refresh', '刷新')}
              </button>
              <button className="primary" onClick={() => setActiveChatId('new')}>
                <MessageSquarePlus />
                {t('New chat', '新建对话')}
              </button>
            </div>

            {chats.length > 0 && (
              <div className="contentToolbar">
                <label className="search contentSearch">
                  <Search />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('Filter content sessions…', '搜索对话内容…')}
                    aria-label={t('Filter content', '搜索内容')}
                  />
                </label>
              </div>
            )}

            {chats.length === 0 ? (
              <div className="empty">
                <MessageSquare />
                <h2>{t('No content sessions yet', '暂无对话内容')}</h2>
                <p>
                  {t(
                    'Start a chat with your selected local agent or LLM, drag and drop files as context, and publish the finished session through DSphere Browser.',
                    '点击“新建对话”与本地智能体或大模型协作创作内容，支持拖拽添加文件，每个会话独立存盘并可通过 DSphere 浏览器自动发布。'
                  )}
                </p>
                <button className="primary" onClick={() => setActiveChatId('new')}>
                  <MessageSquarePlus />
                  {t('New chat', '新建对话')}
                </button>
              </div>
            ) : (
              <div className="tableCard contentList">
                <table>
                  <thead>
                    <tr>
                      <th>{t('Content', '内容')}</th>
                      <th>{t('Files', '文件')}</th>
                      <th>{t('Length', '消息与字数')}</th>
                      <th className="contentRightCol">{t('Updated', '修改时间')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((c) => (
                      <tr
                        key={c.id}
                        className="contentTableRow"
                        role="button"
                        tabIndex={0}
                        onClick={() => setActiveChatId(c.id)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            setActiveChatId(c.id)
                          }
                        }}
                      >
                        <td>
                          <div className="contentCardLead">
                            {c.coverPreviewUrl ? (
                              <img
                                className="contentCardCover"
                                src={c.coverPreviewUrl}
                                alt={c.coverName || c.title}
                              />
                            ) : (
                              <span className="contentCardCoverPlaceholder" aria-hidden>
                                <MessageSquare className="contentDocIcon" />
                              </span>
                            )}
                            <div className="contentDocCell">
                              <strong className="contentRowTitle">{c.title}</strong>
                              <div className="contentDocSubRow">
                                {c.engine && <Identity id={c.engine} />}
                                {c.model && (
                                  <span className="pill muted">
                                    <LocalModel id={c.model} />
                                  </span>
                                )}
                                {c.excerpt && (
                                  <small className="contentExcerptInline">· {c.excerpt}</small>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="nowrapCell">
                          <small className="contentCountBadges">
                            {c.coverCount > 0 && (
                              <span className="pill muted" title={t('Covers', '封面')}>
                                <ImageIcon style={{ width: 11, height: 11 }} /> {c.coverCount}
                              </span>
                            )}
                            {c.fileCount > 0 && (
                              <span className="pill muted" title={t('Files', '文件')}>
                                <Paperclip style={{ width: 11, height: 11 }} /> {c.fileCount}
                              </span>
                            )}
                            {c.coverCount === 0 && c.fileCount === 0 && '—'}
                          </small>
                        </td>
                        <td className="nowrapCell">
                          <small>
                            {c.messageCount} {t('msgs', '条')} · {c.wordCount.toLocaleString(localeStr)}{' '}
                            {t('words', '字')}
                          </small>
                        </td>
                        <td className="contentRightCol">
                          <div className="contentRowRight">
                            <small className="contentRowDate">
                              {new Date(c.updatedAt).toLocaleDateString(localeStr)}
                            </small>
                            <div className="contentRowHoverActions">
                              {(c.messageCount > 0 || c.fileCount > 0) && (
                                <button
                                  type="button"
                                  className="sm"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    openQueueComposer({ sessionId: c.id })
                                  }}
                                >
                                  <Send />
                                  {t('Publish', '发布')}
                                </button>
                              )}
                              <button
                                type="button"
                                className="sm"
                                aria-label={t('Delete chat', '删除对话')}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setDeletingChat(c)
                                }}
                              >
                                <Trash2 />
                                {t('Delete', '删除')}
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {!filtered.length && (
                      <tr>
                        <td colSpan={4}>
                          <div className="comboboxEmpty">
                            <small>{t('No matching content sessions', '没有匹配的对话内容')}</small>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {deletingChat && (
              <ConfirmDialog
                title={t('Delete this chat session?', '确认删除此对话内容？')}
                message={t(
                  `This permanently deletes "${deletingChat.title}", all ${deletingChat.messageCount} messages, and its local context folder on disk.`,
                  `此操作将永久删除“${deletingChat.title}”、全部 ${deletingChat.messageCount} 条消息及其本地磁盘会话目录，且无法撤销。`
                )}
                confirmLabel={t('Delete chat', '确认删除')}
                close={() => setDeletingChat(null)}
                onConfirm={() =>
                  run(async () => {
                    await call('content.chatDelete', { brand: brand(), id: deletingChat.id })
                    setDeletingChat(null)
                    await reloadAll()
                    notify(t('Chat session deleted', '已删除对话内容'))
                  })
                }
              />
            )}
          </>
        )}
      </div>
    </section>
  )
}

function ContentChatWorkspace({
  sessionId,
  defaultEngine,
  onSessionCreated,
  onUpdated,
  onBack
}: {
  sessionId: string | null
  defaultEngine: string
  onSessionCreated: (id: string) => void
  onUpdated: () => void
  onBack: () => void
}) {
  const { data } = state()
  const [detail, setDetail] = useState<ChatDetail | null>(null)
  const selection = useChatChoice(defaultEngine)
  const { setChoice, settings } = selection
  const { engine } = selection.choice
  const [title, setTitle] = useState('')
  const [draftMsg, setDraftMsg] = useState('')
  const [pendingMsg, setPendingMsg] = useState('')
  const [sending, setSending] = useState(false)
  const [attaching, setAttaching] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [catalogOpen, setCatalogOpen] = useState(true)
  const [catalogTab, setCatalogTab] = useState<'artifacts' | 'covers'>('artifacts')
  const [coverPreset, setCoverPreset] = useState('portrait-3x4')
  const [composerCoverPreset, setComposerCoverPreset] = useState('')
  const [promotePreset, setPromotePreset] = useState('portrait-3x4')
  const [workingCover, setWorkingCover] = useState(false)
  const [previewArtifactId, setPreviewArtifactId] = useState('')
  const [previewCoverId, setPreviewCoverId] = useState('')
  const [artifactView, setArtifactView] = useState<'preview' | 'source'>('preview')
  const dragDepthRef = useRef(0)
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const readyEngine = useEngineReady(engine)
  const messages = detail?.messages || []
  const files = detail?.files || []
  const covers = detail?.covers || []

  const sessionImages = useMemo(() => {
    const map: Record<string, string> = {}
    for (const f of files) {
      if (!f.previewUrl) continue
      map[f.name] = f.previewUrl
      map[`./${f.name}`] = f.previewUrl
      map[`files/${f.name}`] = f.previewUrl
      map[`./files/${f.name}`] = f.previewUrl
      map[f.storedName] = f.previewUrl
      map[f.path] = f.previewUrl
      try {
        map[encodeURI(f.name)] = f.previewUrl
      } catch {
        /* ignore */
      }
    }
    return map
  }, [files])

  const filesByMessage = useMemo(() => {
    const map = new Map<string, SessionFileItem[]>()
    for (const f of files) {
      if (!f.messageId) continue
      const list = map.get(f.messageId) || []
      list.push(f)
      map.set(f.messageId, list)
    }
    return map
  }, [files])

  const artifacts = useMemo(
    () => buildSessionArtifacts(detail, data?.locale || 'en', t),
    [detail, data?.locale]
  )

  useEffect(() => {
    if (previewArtifactId && !artifacts.some((a) => a.id === previewArtifactId)) {
      setPreviewArtifactId('')
    }
  }, [artifacts, previewArtifactId])

  useEffect(() => {
    if (previewCoverId && !covers.some((c) => c.id === previewCoverId)) {
      setPreviewCoverId('')
    }
  }, [covers, previewCoverId])

  const previewArtifact = useMemo(
    () => (previewArtifactId ? artifacts.find((a) => a.id === previewArtifactId) || null : null),
    [artifacts, previewArtifactId]
  )

  const previewCover = useMemo(
    () => (previewCoverId ? covers.find((c) => c.id === previewCoverId) || null : null),
    [covers, previewCoverId]
  )

  function openArtifact(id: string) {
    setPreviewCoverId('')
    setPreviewArtifactId(id)
    setArtifactView('preview')
  }

  function openCover(id: string) {
    setPreviewArtifactId('')
    setPreviewCoverId(id)
  }

  function openImageBySrc(rawSrc: string) {
    const clean = rawSrc.replace(/^\.\//, '')
    let decoded = clean
    try {
      decoded = decodeURIComponent(clean)
    } catch {
      /* ignore */
    }
    const base = decoded.split(/[\\/]/).pop() || decoded
    const match = files.find(
      (f) =>
        f.name === decoded ||
        f.name === base ||
        f.storedName === base ||
        f.path === rawSrc ||
        `files/${f.name}` === decoded
    )
    if (match) openArtifact('file:' + match.id)
  }

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 220) + 'px'
  }, [draftMsg])

  useEffect(() => {
    setPreviewArtifactId('')
    setPreviewCoverId('')
    setComposerCoverPreset('')
    if (!sessionId) {
      setDetail(null)
      setTitle('')
      setChoice({ engine: defaultEngine, model: '', effort: '' })
      return
    }
    let active = true
    void call('content.chatRead', { brand: brand(), id: sessionId })
      .then((res) => {
        if (!active) return
        setDetail(res)
        setTitle(res.session.title)
        setChoice((previous) => ({
          engine: res.session.engine || previous.engine,
          model: res.session.model || '',
          effort: res.session.effort || '',
          info: previous.info
        }))
      })
      .catch(() => {
        if (active) notify(t('Could not load chat session', '无法加载对话内容'), true)
      })
    return () => {
      active = false
    }
  }, [sessionId])

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: 'smooth' })
  }, [detail?.messages.length, sending])

  async function saveTitle() {
    if (!detail) return
    const next = title.trim()
    if (!next || next === detail.session.title) {
      setTitle(detail.session.title)
      return
    }
    try {
      const updated = await call('content.chatRename', {
        brand: brand(),
        id: detail.session.id,
        title: next
      })
      setDetail(updated)
      setTitle(updated.session.title)
      onUpdated()
    } catch {
      setTitle(detail.session.title)
    }
  }

  async function attachFromPicker() {
    if (attaching || sending) return
    setAttaching(true)
    try {
      const res = await call('content.chatAttachFiles', {
        brand: brand(),
        ...(detail ? { sessionId: detail.session.id } : {}),
        ...(engine ? { engine } : {}),
        ...settings
      })
      if (!res) return
      setDetail(res)
      setTitle(res.session.title)
      if (!sessionId) onSessionCreated(res.session.id)
      else onUpdated()
    } catch {
      notify(t('Failed to attach files', '添加文件失败'), true)
    } finally {
      setAttaching(false)
    }
  }

  async function attachDroppedFiles(fileList: FileList | File[]) {
    const items = Array.from(fileList)
    if (!items.length || attaching || sending) return
    setAttaching(true)
    try {
      let currentSessionId = detail?.session.id
      let latest: ChatDetail | null = null
      let added = 0
      for (const file of items) {
        if (file.size <= 0 || file.size > 48 * 1024 * 1024) continue
        const bytes = new Uint8Array(await file.arrayBuffer())
        latest = await call('content.chatAttachBytes', {
          brand: brand(),
          ...(currentSessionId ? { sessionId: currentSessionId } : {}),
          ...(engine ? { engine } : {}),
          ...settings,
          name: file.name || 'file',
          mime: file.type || '',
          bytes
        })
        currentSessionId = latest.session.id
        added++
      }
      if (latest) {
        setDetail(latest)
        setTitle(latest.session.title)
        if (!sessionId) onSessionCreated(latest.session.id)
        else onUpdated()
        notify(t(`Added ${added} file(s) to session folder`, `已将 ${added} 个文件添加到当前会话目录`))
      }
    } catch {
      notify(t('Could not add dropped file(s)', '添加拖入的文件失败'), true)
    } finally {
      setAttaching(false)
    }
  }

  async function removeFile(fileId: string) {
    if (!detail || sending) return
    try {
      const updated = await call('content.chatRemoveFile', {
        brand: brand(),
        sessionId: detail.session.id,
        fileId
      })
      setDetail(updated)
      onUpdated()
    } catch {
      notify(t('Could not remove file', '移除文件失败'), true)
    }
  }

  async function uploadCover() {
    if (!detail || workingCover || sending) return
    setWorkingCover(true)
    try {
      const updated = await call('content.chatAddCoverFiles', {
        brand: brand(),
        sessionId: detail.session.id,
        presetId: coverPreset
      })
      if (!updated) return
      setDetail(updated)
      onUpdated()
      notify(t('Cover added to session', '已添加封面到当前会话'))
    } catch (e) {
      const err = errorText(e)
      notify(err.message, true)
    } finally {
      setWorkingCover(false)
    }
  }

  function startCoverDesignInChat(presetId: string) {
    const preset = coverPresetFor(presetId)
    setCoverPreset(presetId)
    setComposerCoverPreset(presetId)
    if (!draftMsg.trim() && preset) {
      setDraftMsg(
        t(
          `Design a ${preset.name.en} (${preset.width}×${preset.height}, ${preset.ratio}) cover for this content.`,
          `请为本内容设计一张 ${preset.name['zh-CN']}（${preset.width}×${preset.height}，${preset.ratio}）封面。`
        )
      )
    }
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  async function promoteFileAsCover(fileId: string, presetId: string) {
    if (!detail || workingCover) return
    setWorkingCover(true)
    try {
      const updated = await call('content.chatPromoteCover', {
        brand: brand(),
        sessionId: detail.session.id,
        fileId,
        presetId
      })
      setDetail(updated)
      onUpdated()
      setCatalogTab('covers')
      setCatalogOpen(true)
      notify(t('Saved image as platform cover', '已设为平台封面'))
    } catch (e) {
      const err = errorText(e)
      notify(err.message, true)
    } finally {
      setWorkingCover(false)
    }
  }

  async function removeCover(coverId: string) {
    if (!detail || workingCover) return
    try {
      const updated = await call('content.chatRemoveCover', {
        brand: brand(),
        sessionId: detail.session.id,
        coverId
      })
      setDetail(updated)
      if (previewCoverId === coverId) setPreviewCoverId('')
      onUpdated()
    } catch {
      notify(t('Could not remove cover', '移除封面失败'), true)
    }
  }

  async function sendMessage(overrideText?: string) {
    const text = (overrideText ?? draftMsg).trim()
    if (!text || !readyEngine || sending) return
    setSending(true)
    setPendingMsg(text)
    setDraftMsg('')
    try {
      const res = await call('content.chatSend', {
        brand: brand(),
        ...(detail ? { sessionId: detail.session.id } : {}),
        engine,
        ...settings,
        ...(composerCoverPreset ? { coverPresetId: composerCoverPreset } : {}),
        message: text
      })
      setDetail(res)
      setTitle(res.session.title)
      if (!sessionId) onSessionCreated(res.session.id)
      else onUpdated()
    } catch (e) {
      setDraftMsg(text)
      const err = errorText(e)
      notify(err.message, err.code !== 'canceled')
    } finally {
      setPendingMsg('')
      setSending(false)
    }
  }

  async function exportSession() {
    if (!detail) return
    await run(async () => {
      const staged = await call('content.chatExport', { brand: brand(), id: detail.session.id })
      await refresh()
      const exported = await call('export.prepare', {
        brand: brand(),
        id: staged.id,
        revision: staged.revision
      })
      if (exported) notify(t('Exported package · ', '已导出内容包 · ') + exported.name)
    })
  }

  function handleDragEnter(e: DragEvent) {
    if (!e.dataTransfer?.types?.includes('Files')) return
    e.preventDefault()
    dragDepthRef.current++
    setDragging(true)
  }

  function handleDragOver(e: DragEvent) {
    if (!e.dataTransfer?.types?.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }

  function handleDragLeave(e: DragEvent) {
    if (!e.dataTransfer?.types?.includes('Files')) return
    e.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setDragging(false)
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault()
    dragDepthRef.current = 0
    setDragging(false)
    if (e.dataTransfer?.files?.length) {
      void attachDroppedFiles(e.dataTransfer.files)
    }
  }

  const localeStr = data?.locale || 'en'
  const localeKey: 'en' | 'zh-CN' = localeStr === 'zh-CN' ? 'zh-CN' : 'en'
  const isHero = messages.length === 0 && files.length === 0 && covers.length === 0 && !sending

  const composer = (
    <div className={'ewComposerRoot' + (isHero ? ' hero' : '')}>
      <form
        className="ewComposerCard"
        onSubmit={(e) => {
          e.preventDefault()
          void sendMessage()
        }}
      >
        {files.length > 0 && (
          <div className="ewAttachmentRail">
            {files.map((f) => (
              <span key={f.id} className="ewAttachmentChip" title={f.path}>
                <button
                  type="button"
                  className="ewAttachmentSelect"
                  onClick={() => openArtifact('file:' + f.id)}
                >
                  {f.previewUrl ? (
                    <img src={f.previewUrl} alt="" className="ewAttachmentThumb" />
                  ) : (
                    <FileText className="ewAttachmentIcon" aria-hidden />
                  )}
                  <span className="ewAttachmentName">{f.name}</span>
                  <small className="ewAttachmentSize">{formatArtifactSize(f.size)}</small>
                </button>
                <button
                  type="button"
                  className="ewAttachmentRemove"
                  aria-label={t('Remove ', '移除 ') + f.name}
                  onClick={() => void removeFile(f.id)}
                >
                  <X />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="ewComposerScroll">
          <textarea
            ref={inputRef}
            className="ewComposerInput"
            name="chatPrompt"
            rows={isHero ? 2 : 1}
            value={draftMsg}
            disabled={sending}
            onChange={(e) => setDraftMsg(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void sendMessage()
              }
            }}
            placeholder={
              readyEngine
                ? composerCoverPreset
                  ? (() => {
                      const p = coverPresetFor(composerCoverPreset)
                      return p
                        ? t(
                            `Describe or tune the ${p.width}×${p.height} (${p.ratio}) cover design…`,
                            `描述或微调 ${p.width}×${p.height} (${p.ratio}) 封面设计（如标题、配色、构图）…`
                          )
                        : t('Describe or tune the cover design…', '描述或微调封面设计…')
                    })()
                  : t(
                      'Describe what to write, or drop files here…',
                      '输入你想创作的主题、修改意见，或直接拖入参考文件与素材…'
                    )
                : t(
                    'Choose a ready local agent or LLM below to start…',
                    '请先在下方选择一个就绪的本地智能体或大模型…'
                  )
            }
          />
        </div>
        <div className="ewComposerRow">
          <div className="ewComposerTools">
            <button
              type="button"
              className="ewAddCircle"
              disabled={attaching || sending}
              aria-label={t('Add files', '添加文件')}
              title={t('Add files to this chat session', '向当前会话添加文件')}
              onClick={() => void attachFromPicker()}
            >
              {attaching ? (
                <Loader2 className="spin" style={{ width: 15, height: 15 }} />
              ) : (
                <Plus style={{ width: 16, height: 16 }} />
              )}
            </button>
            {composerCoverPreset ? (
              <div className="composerCoverBar">
                <CoverPresetCombobox
                  compact
                  placement={isHero ? 'down' : 'up'}
                  value={composerCoverPreset}
                  onChange={(id) => {
                    setComposerCoverPreset(id)
                    setCoverPreset(id)
                  }}
                  ariaLabel={t('Composer cover resolution', '封面分辨率规格')}
                />
                <button
                  type="button"
                  className="composerCoverClear"
                  aria-label={t('Exit cover mode', '退出封面模式')}
                  title={t('Exit cover mode', '退出封面模式')}
                  onClick={() => setComposerCoverPreset('')}
                >
                  <X />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="sm ghost composerCoverToggle"
                disabled={sending}
                aria-label={t('Cover mode', '封面设计模式')}
                title={t(
                  'Generate and tune platform-sized covers directly in chat',
                  '在对话中生成并反复微调适配各平台分辨率的封面'
                )}
                onClick={() => setComposerCoverPreset(coverPreset)}
              >
                <ImageIcon style={{ width: 14, height: 14 }} />
                {t('Cover', '封面')}
              </button>
            )}
          </div>
          <div className="ewComposerTrailing">
            <ChatEngineMenu
              selection={selection}
              onChange={(choice) => {
                setChoice(choice)
                set({ profile: choice.engine })
              }}
            />
            {sending ? (
              <button
                type="button"
                className="ewSendCircle"
                data-sending=""
                aria-label={t('Stop', '停止')}
                onClick={() => window.social.cancel()}
              >
                <Square style={{ width: 12, height: 12, fill: 'currentColor' }} />
              </button>
            ) : (
              <button
                type="submit"
                className="ewSendCircle"
                aria-label={t('Send', '发送')}
                disabled={!draftMsg.trim() || !readyEngine}
              >
                <ArrowUp style={{ width: 16, height: 16, strokeWidth: 2.2 }} />
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  )

  return (
    <section
      className={'view chatWorkspace' + (dragging ? ' isDragging' : '')}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {dragging && (
        <div className="chatDropOverlay" aria-live="polite">
          <Upload />
          <b>{t('Drop files to add to this chat session', '松开鼠标以将文件添加到当前会话目录')}</b>
          <small>
            {t(
              'Files are copied into this session’s dedicated folder on disk',
              '文件将保存至本会话专属本地目录，作为创作与发布上下文'
            )}
          </small>
        </div>
      )}

      <div className="chatTopBar">
        <button type="button" className="sm ghost" onClick={onBack}>
          <ArrowLeft />
          {t('Content', '内容库')}
        </button>
        {detail ? (
          <input
            className="chatTitleInput"
            aria-label={t('Session title', '对话标题')}
            value={title}
            placeholder={t('New content chat', '新建内容对话')}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => void saveTitle()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
          />
        ) : (
          <span className="push" />
        )}
        {detail && (artifacts.length > 0 || covers.length > 0) && (
          <button
            type="button"
            className={'sm' + (catalogOpen ? '' : ' ghost')}
            aria-pressed={catalogOpen}
            onClick={() => setCatalogOpen((v) => !v)}
          >
            <Layers />
            {t('Artifacts', '产物')} · {artifacts.length}
            {covers.length > 0 ? ` / ${covers.length} ${t('covers', '封面')}` : ''}
          </button>
        )}
        {detail && (
          <button
            type="button"
            className="sm ghost"
            title={detail.folderPath}
            onClick={() =>
              void call('content.chatOpenFolder', { brand: brand(), id: detail.session.id })
            }
          >
            <FolderOpen />
            {t('Folder', '目录')}
          </button>
        )}
        {detail && (messages.length > 0 || files.length > 0) && (
          <button type="button" className="sm" onClick={() => void exportSession()}>
            <Download />
            {t('Export', '导出')}
          </button>
        )}
        {detail && (
          <button
            type="button"
            className="sm ghost"
            aria-label={t('Delete chat', '删除对话')}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 />
          </button>
        )}
        {detail && (
          <button
            type="button"
            className="sm primary"
            disabled={(!messages.length && !files.length) || sending}
            onClick={() => openQueueComposer({ sessionId: detail.session.id })}
          >
            <Send />
            {t('Prepare to publish…', '准备发布…')}
          </button>
        )}
      </div>

      {isHero ? (
        <div className="ewHeroRoot">
          <div className="ewHeroStack">
            <h1 className="ewHeroHeadline">
              {t('What would you like to publish?', '今天想创作什么内容？')}
            </h1>
            {composer}
          </div>
        </div>
      ) : (
        <div
          className={
            'chatSplit' +
            (catalogOpen && (artifacts.length > 0 || covers.length > 0 || !!detail) ? '' : ' single')
          }
        >
          <div className="chatPane">
            <div className="chatMessages">
              <div className="chatMessagesInner">
                {messages.map((m) => (
                  <div key={m.id} className={'chatTurn ' + m.role}>
                    <div className="chatTurnMeta">
                      {m.role === 'user' ? (
                        <b>{t('You', '我')}</b>
                      ) : (
                        <Identity id={m.engine || engine} />
                      )}
                      <small>{new Date(m.createdAt).toLocaleTimeString(localeStr)}</small>
                    </div>
                    {m.role === 'user' ? (
                      <div className="chatUserBubble">{m.content}</div>
                    ) : (
                      <div className="chatAssistantBody">
                        <MarkdownView
                          body={m.content}
                          images={sessionImages}
                          onImageClick={openImageBySrc}
                        />
                        {(filesByMessage.get(m.id) || []).length > 0 && (
                          <div className="chatInlineArtifacts">
                            {(filesByMessage.get(m.id) || []).map((f) => {
                              const matchedPresetFromName = coverPresetFor(
                                f.name.match(/^([a-z0-9-]+?)-(?:exec|cover|graphic)/)?.[1] || ''
                              )
                              const inferredPreset =
                                matchedPresetFromName ||
                                (f.width && f.height ? inferCoverPreset(f.width, f.height) : null) ||
                                coverPresetFor(composerCoverPreset || coverPreset)
                              const existingCover = covers.find((cv) => cv.name === f.name)
                              return f.previewUrl ? (
                                <div
                                  key={f.id}
                                  className={
                                    'chatInlineImageCard' +
                                    (previewArtifact?.id === 'file:' + f.id ? ' active' : '')
                                  }
                                >
                                  <button
                                    type="button"
                                    className="chatInlineImageBtn"
                                    onClick={() => {
                                      if (inferredPreset) setPromotePreset(inferredPreset.id)
                                      openArtifact('file:' + f.id)
                                    }}
                                  >
                                    <img src={f.previewUrl} alt={f.name} className="chatInlineImage" />
                                  </button>
                                  <div className="chatInlineFooter">
                                    <div className="chatInlineMeta">
                                      <span>{f.name}</span>
                                      <small>
                                        {f.width && f.height ? `${f.width}×${f.height} · ` : ''}
                                        {formatArtifactSize(f.size)}
                                      </small>
                                    </div>
                                    {existingCover ? (
                                      <span className="pill ok">{t('Final cover', '已设为封面')}</span>
                                    ) : (
                                      inferredPreset && (
                                        <button
                                          type="button"
                                          className="sm"
                                          disabled={workingCover}
                                          onClick={() =>
                                            void promoteFileAsCover(f.id, inferredPreset.id)
                                          }
                                        >
                                          <ImageIcon />
                                          {t('Set as cover', '设为封面')}
                                        </button>
                                      )
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <button
                                  key={f.id}
                                  type="button"
                                  className={
                                    'chatInlineCard' +
                                    (previewArtifact?.id === 'file:' + f.id ? ' active' : '')
                                  }
                                  onClick={() => openArtifact('file:' + f.id)}
                                >
                                  <FileText aria-hidden />
                                  <span className="chatInlineCardText">
                                    <b>{f.name}</b>
                                    <small>
                                      {t('Generated artifact', '已生成产物')} ·{' '}
                                      {formatArtifactSize(f.size)}
                                    </small>
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
                {sending && pendingMsg && (
                  <div className="chatTurn user">
                    <div className="chatTurnMeta">
                      <b>{t('You', '我')}</b>
                    </div>
                    <div className="chatUserBubble">{pendingMsg}</div>
                  </div>
                )}
                {sending && (
                  <div className="chatTurn assistant">
                    <div className="chatTurnMeta">
                      <Identity id={engine} />
                    </div>
                    <div className="chatThinking">
                      <Loader2 className="spin" />
                      <small>{t('Drafting response…', '正在生成内容…')}</small>
                    </div>
                  </div>
                )}
                <div ref={endRef} />
              </div>
            </div>
            {composer}
          </div>

          {catalogOpen && (artifacts.length > 0 || covers.length > 0 || !!detail) && (
            <aside className="chatPreviewPane artifactsPane" aria-label={t('Artifacts', '会话产物')}>
              <div className="artifactsHead">
                <div className="artifactsTabGroup" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={catalogTab === 'artifacts'}
                    className={catalogTab === 'artifacts' ? 'active' : ''}
                    onClick={() => setCatalogTab('artifacts')}
                  >
                    {t('Artifacts', '产物')}
                    <span className="pill muted">{artifacts.length}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={catalogTab === 'covers'}
                    className={catalogTab === 'covers' ? 'active' : ''}
                    onClick={() => setCatalogTab('covers')}
                  >
                    {t('Covers', '封面')}
                    <span className="pill muted">{covers.length}</span>
                  </button>
                </div>
                <span className="push" />
                {catalogTab === 'artifacts' && (
                  <button
                    type="button"
                    className="sm ghost iconOnly"
                    disabled={attaching || sending}
                    title={t('Add files', '添加文件')}
                    aria-label={t('Add file', '添加文件')}
                    onClick={() => void attachFromPicker()}
                  >
                    <Plus />
                  </button>
                )}
              </div>

              {catalogTab === 'artifacts' ? (
                <div
                  className="artifactsCatalog fullHeight"
                  role="listbox"
                  aria-label={t('Artifact catalog', '产物目录')}
                >
                  {artifacts.map((item) => {
                    const active = previewArtifact?.id === item.id
                    const Icon =
                      item.kind === 'image'
                        ? ImageIcon
                        : item.kind === 'html'
                          ? Globe
                          : item.kind === 'code'
                            ? Code2
                            : item.kind === 'markdown'
                              ? FileText
                              : File
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={'artifactRow' + (active ? ' active' : '')}
                        onClick={() => openArtifact(item.id)}
                      >
                        {item.file?.previewUrl ? (
                          <img src={item.file.previewUrl} alt="" className="artifactThumb" />
                        ) : (
                          <span className="artifactIconBox" aria-hidden>
                            <Icon />
                          </span>
                        )}
                        <span className="artifactRowMain">
                          <span className="artifactRowTitle">{item.title}</span>
                          <small className="artifactRowMeta">
                            {item.badge} · {item.meta}
                          </small>
                        </span>
                      </button>
                    )
                  })}
                  {!artifacts.length && (
                    <div className="empty coverEmpty">
                      <Layers />
                      <small>{t('No artifacts yet', '暂无产物')}</small>
                    </div>
                  )}
                </div>
              ) : (
                <div className="coversPanel">
                  <div className="coversControls">
                    <CoverPresetCombobox
                      value={coverPreset}
                      onChange={setCoverPreset}
                      ariaLabel={t('Target cover resolution', '目标封面分辨率')}
                    />
                    <div className="coversActionRow">
                      <button
                        type="button"
                        className="sm"
                        disabled={!detail || workingCover || sending}
                        onClick={() => void uploadCover()}
                      >
                        <Upload />
                        {t('Upload', '上传封面')}
                      </button>
                      <button
                        type="button"
                        className="sm primary"
                        disabled={!detail || sending}
                        onClick={() => startCoverDesignInChat(coverPreset)}
                      >
                        <Sparkles />
                        {t('Design in chat', '在对话中生成')}
                      </button>
                    </div>
                  </div>

                  <div
                    className="artifactsCatalog fullHeight"
                    role="listbox"
                    aria-label={t('Session covers', '会话封面')}
                  >
                    {covers.map((cv) => {
                      const preset = coverPresetFor(cv.presetId)
                      const ratioOk =
                        !preset || !cv.width || !cv.height
                          ? true
                          : coverRatioMatches(cv.width, cv.height, preset.width, preset.height)
                      const active = previewCover?.id === cv.id
                      return (
                        <div key={cv.id} className={'coverRowWrap' + (active ? ' active' : '')}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={active}
                            className="artifactRow"
                            onClick={() => openCover(cv.id)}
                          >
                            {cv.previewUrl ? (
                              <img src={cv.previewUrl} alt="" className="artifactThumb" />
                            ) : (
                              <span className="artifactIconBox" aria-hidden>
                                <ImageIcon />
                              </span>
                            )}
                            <span className="artifactRowMain">
                              <span className="artifactRowTitle">
                                {preset ? preset.name[localeKey] : cv.name}
                              </span>
                              <small className="artifactRowMeta">
                                {cv.width > 0
                                  ? `${cv.width}×${cv.height}`
                                  : preset
                                    ? `${preset.width}×${preset.height}`
                                    : ''}
                                {preset ? ` · ${preset.ratio}` : ''}
                                {!ratioOk ? ` · ${t('Ratio differs', '比例不符')}` : ''}
                              </small>
                            </span>
                          </button>
                          <button
                            type="button"
                            className="coverRowRemove"
                            aria-label={t('Remove cover', '移除封面')}
                            onClick={() => void removeCover(cv.id)}
                          >
                            <Trash2 />
                          </button>
                        </div>
                      )
                    })}
                    {!covers.length && (
                      <div className="empty coverEmpty">
                        <ImageIcon />
                        <small>
                          {t(
                            'Upload or generate platform-sized covers (e.g. 1800×766 WeChat, 1080×1440 Xiaohongshu, 1080×1920 Douyin/TikTok).',
                            '上传或生成适配各平台分辨率的封面（如公众号 1800×766、小红书 1080×1440、抖音 1080×1920）。'
                          )}
                        </small>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      )}

      {previewArtifact && (
        <Drawer size="wide" title={previewArtifact.title} close={() => setPreviewArtifactId('')}>
          <div className="artifactDrawerWrap">
            <div className="artifactDrawerBar">
              <div className="artifactDrawerMeta">
                <span className="pill muted">{previewArtifact.badge}</span>
                <small>{previewArtifact.meta}</small>
              </div>
              <div className="artifactsStageActions">
                {previewArtifact.kind === 'image' && previewArtifact.file && detail && (
                  <div className="promoteCoverBar">
                    <CoverPresetCombobox
                      compact
                      align="end"
                      value={promotePreset}
                      onChange={setPromotePreset}
                      ariaLabel={t('Cover preset for promotion', '设为封面的规格')}
                    />
                    <button
                      type="button"
                      className="sm"
                      disabled={workingCover}
                      onClick={() => void promoteFileAsCover(previewArtifact.file!.id, promotePreset)}
                    >
                      <ImageIcon />
                      {t('Set as cover', '设为封面')}
                    </button>
                  </div>
                )}
                {(previewArtifact.kind === 'markdown' ||
                  previewArtifact.kind === 'html' ||
                  previewArtifact.file?.mime === 'image/svg+xml') &&
                  previewArtifact.body !== undefined && (
                    <div className="artifactsViewToggle" role="group">
                      <button
                        type="button"
                        className={artifactView === 'preview' ? 'active' : ''}
                        aria-label={t('Preview', '预览')}
                        onClick={() => setArtifactView('preview')}
                      >
                        <Eye />
                        {t('Preview', '预览')}
                      </button>
                      <button
                        type="button"
                        className={artifactView === 'source' ? 'active' : ''}
                        aria-label={t('Source', '源码')}
                        onClick={() => setArtifactView('source')}
                      >
                        <Code2 />
                        {t('Source', '源码')}
                      </button>
                    </div>
                  )}
                {previewArtifact.file && detail && (
                  <button
                    type="button"
                    className="sm"
                    title={t('Open file in system app', '使用系统应用打开')}
                    onClick={() =>
                      void call('content.chatOpenFile', {
                        brand: brand(),
                        sessionId: detail.session.id,
                        fileId: previewArtifact.file!.id
                      })
                    }
                  >
                    <ExternalLink />
                    {t('Open', '打开')}
                  </button>
                )}
              </div>
            </div>

            <div className="artifactDrawerBody">
              {artifactView === 'source' && previewArtifact.body !== undefined ? (
                <pre className="artifactCodeView">
                  <code>{previewArtifact.body}</code>
                </pre>
              ) : previewArtifact.kind === 'image' && previewArtifact.file?.previewUrl ? (
                <div className="artifactImageCanvas">
                  <img
                    src={previewArtifact.file.previewUrl}
                    alt={previewArtifact.title}
                    className="artifactPreviewImage"
                  />
                </div>
              ) : previewArtifact.kind === 'html' && previewArtifact.body !== undefined ? (
                <iframe
                  className="artifactHtmlFrame"
                  sandbox=""
                  title={previewArtifact.title}
                  srcDoc={previewArtifact.body}
                />
              ) : previewArtifact.kind === 'markdown' && previewArtifact.body !== undefined ? (
                <MarkdownView
                  body={previewArtifact.body}
                  images={sessionImages}
                  onImageClick={openImageBySrc}
                />
              ) : previewArtifact.kind === 'code' && previewArtifact.body !== undefined ? (
                <pre className="artifactCodeView">
                  <code>{previewArtifact.body}</code>
                </pre>
              ) : (
                <div className="empty artifactBinaryEmpty">
                  <File />
                  <b>{previewArtifact.title}</b>
                  <small>
                    {previewArtifact.file?.mime || 'application/octet-stream'} · {previewArtifact.meta}
                  </small>
                  {previewArtifact.file && detail && (
                    <button
                      type="button"
                      className="sm"
                      onClick={() =>
                        void call('content.chatOpenFile', {
                          brand: brand(),
                          sessionId: detail.session.id,
                          fileId: previewArtifact.file!.id
                        })
                      }
                    >
                      <ExternalLink />
                      {t('Open in system app', '使用系统应用打开')}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </Drawer>
      )}

      {previewCover && detail && (
        <Drawer
          size="wide"
          title={
            (coverPresetFor(previewCover.presetId)?.name[localeKey] || previewCover.name) +
            ` · ${previewCover.width > 0 ? `${previewCover.width}×${previewCover.height}` : ''}`
          }
          close={() => setPreviewCoverId('')}
        >
          <div className="artifactDrawerWrap">
            <div className="artifactDrawerBar">
              <div className="artifactDrawerMeta">
                {(() => {
                  const preset = coverPresetFor(previewCover.presetId)
                  const matches =
                    !preset || !previewCover.width || !previewCover.height
                      ? true
                      : coverRatioMatches(
                          previewCover.width,
                          previewCover.height,
                          preset.width,
                          preset.height
                        )
                  return (
                    <>
                      <span className={'pill ' + (matches ? 'ok' : 'warn')}>
                        {preset
                          ? `${preset.width}×${preset.height} (${preset.ratio})`
                          : previewCover.presetId}
                      </span>
                      <small>
                        {previewCover.name} · {formatArtifactSize(previewCover.size)}
                        {!matches
                          ? ` · ${t('Aspect ratio differs from target preset', '实际比例与目标规格不一致')}`
                          : ''}
                      </small>
                    </>
                  )
                })()}
              </div>
              <div className="artifactsStageActions">
                <button
                  type="button"
                  className="sm"
                  onClick={() =>
                    void call('content.chatOpenCover', {
                      brand: brand(),
                      sessionId: detail.session.id,
                      coverId: previewCover.id
                    })
                  }
                >
                  <ExternalLink />
                  {t('Open', '打开')}
                </button>
                <button
                  type="button"
                  className="sm ghost"
                  onClick={() => void removeCover(previewCover.id)}
                >
                  <Trash2 />
                  {t('Remove', '移除')}
                </button>
              </div>
            </div>
            <div className="artifactDrawerBody">
              {previewCover.previewUrl ? (
                <div className="artifactImageCanvas">
                  <img
                    src={previewCover.previewUrl}
                    alt={previewCover.name}
                    className="artifactPreviewImage"
                  />
                </div>
              ) : (
                <div className="empty artifactBinaryEmpty">
                  <ImageIcon />
                  <b>{previewCover.name}</b>
                </div>
              )}
            </div>
          </div>
        </Drawer>
      )}

      {confirmDelete && detail && (
        <ConfirmDialog
          title={t('Delete this chat session?', '确认删除此对话内容？')}
          message={t(
            `This permanently deletes "${detail.session.title}", all ${messages.length} messages, and its local context folder on disk.`,
            `此操作将永久删除“${detail.session.title}”、全部 ${messages.length} 条消息及其本地磁盘会话目录，且无法撤销。`
          )}
          confirmLabel={t('Delete chat', '确认删除')}
          close={() => setConfirmDelete(false)}
          onConfirm={() =>
            run(async () => {
              await call('content.chatDelete', { brand: brand(), id: detail.session.id })
              setConfirmDelete(false)
              notify(t('Chat session deleted', '已删除对话内容'))
              onBack()
            })
          }
        />
      )}
    </section>
  )
}
