import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  Download,
  FileText,
  FolderOpen,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Square,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import type { Output } from '../../shared/api'
import { ConfirmDialog } from './Drawer'
import { MarkdownView } from './MarkdownView'
import { AgentModelCombobox, EngineCombobox } from './Combobox'
import { agentFor } from '../../shared/agents'
import { Identity, useEngineReady } from './Social'
import { brand, call, errorText, notify, openQueueComposer, refresh, run, set, state, t } from './state'

type ChatSummary = Output<'content.chatList'>[number]
type ChatDetail = Output<'content.chatRead'>

function formatSize(bytes: number) {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  return Math.max(1, Math.round(bytes / 1024)) + ' KB'
}

export function ContentLibrary() {
  const { data, socialTick, profile } = state()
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
                      <div className="contentDocCell">
                        <div className="row" style={{ gap: 6 }}>
                          <MessageSquare className="contentDocIcon" aria-hidden />
                          <strong className="contentRowTitle">{c.title}</strong>
                        </div>
                        <div className="contentDocSubRow">
                          {c.engine && <Identity id={c.engine} />}
                          {c.model && <span className="pill muted">{c.model}</span>}
                          {c.excerpt && <small className="contentExcerptInline">· {c.excerpt}</small>}
                        </div>
                      </div>
                    </td>
                    <td className="nowrapCell">
                      <small>
                        {c.fileCount > 0 ? (
                          <span className="pill muted">
                            <Paperclip style={{ width: 11, height: 11 }} /> {c.fileCount}
                          </span>
                        ) : (
                          '—'
                        )}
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
  const [engine, setEngine] = useState(defaultEngine)
  const [agentModel, setAgentModel] = useState('')
  const [title, setTitle] = useState('')
  const [draftMsg, setDraftMsg] = useState('')
  const [pendingMsg, setPendingMsg] = useState('')
  const [sending, setSending] = useState(false)
  const [attaching, setAttaching] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const dragDepthRef = useRef(0)
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const readyEngine = useEngineReady(engine)
  const isLocalAgent = !!agentFor(engine)

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 220) + 'px'
  }, [draftMsg])

  useEffect(() => {
    if (!sessionId) {
      setDetail(null)
      setTitle('')
      setAgentModel('')
      return
    }
    let active = true
    void call('content.chatRead', { brand: brand(), id: sessionId })
      .then((res) => {
        if (!active) return
        setDetail(res)
        setTitle(res.session.title)
        if (res.session.engine) setEngine(res.session.engine)
        setAgentModel(res.session.model || '')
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
        ...(isLocalAgent && agentModel ? { model: agentModel } : {})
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
          ...(isLocalAgent && agentModel ? { model: agentModel } : {}),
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
        ...(isLocalAgent && agentModel ? { model: agentModel } : {}),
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
  const messages = detail?.messages || []
  const files = detail?.files || []
  const isHero = messages.length === 0 && !sending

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
                {f.previewUrl ? (
                  <img src={f.previewUrl} alt="" className="ewAttachmentThumb" />
                ) : (
                  <FileText className="ewAttachmentIcon" aria-hidden />
                )}
                <span className="ewAttachmentName">{f.name}</span>
                <small className="ewAttachmentSize">{formatSize(f.size)}</small>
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
                ? t(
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
            <span className="ewComposerHint">
              {t('Drop files or press Enter to send', '支持拖入文件 · Enter 发送')}
            </span>
          </div>
          <div className="ewComposerTrailing">
            <div className="chatEnginePicker">
              <EngineCombobox
                compact
                placement={isHero ? 'down' : 'up'}
                value={engine}
                onChange={(id) => {
                  if (id !== engine) setAgentModel('')
                  setEngine(id)
                  set({ profile: id })
                }}
                ariaLabel={t('Chat agent or LLM', '创作智能体或模型')}
              />
            </div>
            {isLocalAgent && (
              <div className="chatModelPicker">
                <AgentModelCombobox
                  agentId={engine}
                  value={agentModel}
                  onChange={setAgentModel}
                  placement={isHero ? 'down' : 'up'}
                />
              </div>
            )}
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
            {t('Publish via DSphere…', '去发布…')}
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
        <div className="chatSplit">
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
                        <MarkdownView body={m.content} images={{}} />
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

          <aside className="chatPreviewPane">
            <div className="chatPreviewHead">
              <b>{t('Live Markdown preview', '最新 Markdown 预览')}</b>
              <span className="push" />
              <span className="pill muted">
                {messages.length} {t('turns', '条消息')}
                {files.length > 0 ? ` · ${files.length} ${t('files', '文件')}` : ''}
              </span>
            </div>
            <div className="chatPreviewBody">
              {detail?.latestMarkdown ? (
                <MarkdownView body={detail.latestMarkdown} images={{}} />
              ) : (
                <div className="empty">
                  <FileText />
                  <small>
                    {t(
                      'The latest assistant draft will render here as you chat.',
                      '开始对话后，最新的智能体草稿将在此实时渲染。'
                    )}
                  </small>
                </div>
              )}
            </div>
          </aside>
        </div>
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
