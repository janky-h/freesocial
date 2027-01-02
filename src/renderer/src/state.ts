import { create } from 'zustand'
import type { Draft, Snapshot, Code, BrowserStatus, ActiveJob, ConfirmPrompt } from '../../shared/types'
import type { Key, Input, Output } from '../../shared/api'
export type Page =
  | 'dashboard'
  | 'content'
  | 'queue'
  | 'schedule'
  | 'monitors'
  | 'trends'
  | 'inbox'
  | 'accounts'
  | 'engines'
  | 'browser'
  | 'settings'
export type QueueDraft = {
  open: boolean
  sessionId: string
  artifactIds?: string[]
  accounts: string[]
}
const messages: Record<Code, [string, string]> = {
  invalid: ['Check the values and length of each field.', '请检查各字段内容与长度。'],
  duplicate: ['This item already exists.', '该记录已存在。'],
  forbidden: ['This item is outside the active workspace.', '此记录不属于当前工作区。'],
  stale: [
    'Another edit was saved first. Reload or reopen to use the latest revision.',
    '已有更新版本，请重新打开以使用最新内容。'
  ],
  empty: ['Write some content before exporting.', '请先撰写内容再导出。'],
  size: ['The file or response exceeds the limit.', '文件或响应超过大小限制。'],
  storage: [
    'Could not complete the operation. Check local files and disk space.',
    '操作未完成。请检查本地文件和磁盘空间。'
  ],
  vault: ['The operating system credential store is unavailable.', '系统凭据库不可用。'],
  'agent-unavailable': [
    'The local agent did not return a reply. Check its installation, sign-in and key requirements in Agents & models.',
    '本地智能体未返回回复。请在“智能体与模型”中查看安装、登录及密钥要求。'
  ],
  connection: [
    'Connection failed. Check the selected engine and DSphere Browser.',
    '连接失败，请检查所选引擎和 DSphere 浏览器。'
  ],
  denied: [
    'Access or verification failed. Check the account, permissions and selected engine.',
    '访问或验证失败。请检查账号、权限和所选引擎。'
  ],
  'needs-auth': [
    'Sign-in or verification is required in DSphere Browser. Complete it there, then click Resume.',
    '需要在 DSphere 浏览器中完成登录或验证。完成后请点击“继续”。'
  ],
  unsupported: ['This operation is unavailable here.', '当前环境不支持该操作。'],
  timeout: [
    'The engine timed out before finishing the reply. Try a shorter prompt or retry.',
    '引擎响应超时，请缩短提示词或重试。'
  ],
  canceled: ['Canceled', '已取消'],
  unexpected: ['Operation failed. No success was confirmed.', '操作失败，尚未确认成功。']
}
export function emptyQueueDraft(): QueueDraft {
  return { open: false, sessionId: '', accounts: [] }
}
export const state = create<{
  data: Snapshot | null
  draft: Draft
  dirty: boolean
  page: Page
  accountCenterId: string
  engineTab: 'local' | 'providers'
  busy: boolean
  notice: string
  error: boolean
  browser: BrowserStatus | null
  profile: string
  activeJobs: ActiveJob[]
  confirmQueue: Array<{ id: string; prompt: ConfirmPrompt }>
  queueDraft: QueueDraft
  socialTick: number
  agentScan: 'idle' | 'scanning' | 'ready' | 'failed'
  agentResults: Output<'agent.scan'> | null
}>(() => ({
  data: null,
  draft: blank(),
  dirty: false,
  page: 'dashboard',
  accountCenterId: '',
  engineTab: 'local',
  busy: false,
  notice: '',
  error: false,
  browser: null,
  profile: '',
  activeJobs: [],
  confirmQueue: [],
  queueDraft: emptyQueueDraft(),
  socialTick: 0,
  agentScan: 'idle',
  agentResults: null
}))
export function blank(): Draft {
  return {
    id: crypto.randomUUID(),
    title: '',
    body: '',
    revision: 0,
    account: null,
    source: null,
    updated: 0,
    attachments: [],
    reminder: null
  }
}
export const get = state.getState,
  set = state.setState
export const t = (en: string, zh: string) => (get().data?.locale === 'zh-CN' ? zh : en)
export function errorText(e: unknown): { code: Code; message: string } {
  const raw = e instanceof Error ? (e.message as Code) : 'unexpected'
  const pair = messages[raw]
  return { code: pair ? raw : 'unexpected', message: t(...(pair || messages.unexpected)) }
}
let timer: number
export function notify(notice: string, error = false) {
  clearTimeout(timer)
  set({ notice, error })
  if (!error) timer = window.setTimeout(() => set({ notice: '' }), 4500)
}
export async function call<K extends Key>(op: K, data: Input<K>): Promise<Output<K>> {
  const r = await window.social.call(op, data)
  if (!r.ok) throw new Error(r.error)
  return r.result
}
export async function run(fn: () => Promise<unknown>) {
  if (get().busy) return
  set({ busy: true, notice: '', error: false })
  try {
    await fn()
  } catch (e) {
    const code = e instanceof Error ? (e.message as Code) : 'unexpected'
    notify(t(...(messages[code] || messages.unexpected)), code !== 'canceled')
  } finally {
    set({ busy: false })
  }
}
export async function runBackground(fn: () => Promise<unknown>) {
  set({ notice: '', error: false })
  try {
    await fn()
  } catch (e) {
    const code = e instanceof Error ? (e.message as Code) : 'unexpected'
    notify(t(...(messages[code] || messages.unexpected)), code !== 'canceled')
  }
}
export function brand() {
  return get().data!.active
}
export async function refresh() {
  const data = await call('workspace.list', {})
  set({ data, socialTick: get().socialTick + 1 })
  return data
}
// Discovery never holds the workspace busy or chooses a task engine.
export async function scanAgents() {
  if (get().agentScan === 'scanning') return
  set({ agentScan: 'scanning' })
  if (!get().agentResults) {
    const cached = await call('agent.list', {}).catch(() => [])
    if (cached.length) set({ agentResults: cached })
  }
  try {
    const agentResults = await call('agent.scan', {})
    set({ agentResults, agentScan: 'ready' })
    return agentResults
  } catch {
    set({ agentScan: 'failed' })
  }
}
export async function init() {
  let data = await refresh()
  if (!data.active) {
    data = await call('workspace.create', { name: t('My workspace', '我的工作区') })
    set({ data })
  }
  set({ draft: data.drafts[0] || blank(), profile: data.automationBinding?.engine || '' })
  void scanAgents()
}
export function go(page: Page, engineTab?: 'local' | 'providers') {
  set({ page, accountCenterId: '', ...(engineTab ? { engineTab } : {}) })
}
export function openAccountCenter(id: string) {
  set({ page: 'accounts', accountCenterId: id })
}
export function openQueueComposer(prefill?: Partial<Omit<QueueDraft, 'open'>>) {
  set({
    page: 'queue',
    queueDraft: {
      open: true,
      sessionId: prefill?.sessionId ?? '',
      ...(prefill?.artifactIds ? { artifactIds: prefill.artifactIds } : {}),
      accounts: prefill?.accounts ?? []
    }
  })
}
export function closeQueueComposer() {
  set({ queueDraft: emptyQueueDraft() })
}
export function pushConfirm(id: string, prompt: ConfirmPrompt) {
  set((s) =>
    s.confirmQueue.some((item) => item.id === id)
      ? s
      : { confirmQueue: [...s.confirmQueue, { id, prompt }] }
  )
}
export function resolveConfirm(id: string, accepted: boolean) {
  const exists = get().confirmQueue.some((item) => item.id === id)
  if (!exists) return
  set((s) => ({ confirmQueue: s.confirmQueue.filter((item) => item.id !== id) }))
  window.social.respondConfirm?.(id, accepted)
}
export function changeBrand(
  id: string,
  name?: string,
  destination: 'dashboard' | 'schedule' = 'dashboard'
) {
  return run(async () => {
    const data = name ? await call('workspace.create', { name }) : await call('workspace.select', { id })
    set({
      data,
      page: destination,
      accountCenterId: '',
      profile: data.automationBinding?.engine || '',
      queueDraft: emptyQueueDraft(),
      socialTick: get().socialTick + 1
    })
  })
}
export function exportDraft(docId?: string) {
  return run(async () => {
    const data = get().data!
    const target = docId ? data.drafts.find((d) => d.id === docId) : data.drafts[0]
    if (!target || !target.revision) throw new Error('empty')
    const exported = await call('export.prepare', {
      brand: brand(),
      id: target.id,
      revision: target.revision
    })
    if (exported) notify(t('Exported · ', '已导出 · ') + exported.name)
  })
}
export function locale(next?: Snapshot['locale']) {
  return run(async () => {
    const current = get().data!.locale
    const target = next ?? (current === 'en' ? 'zh-CN' : 'en')
    if (target === current) return
    const locale = await call('workspace.language', { locale: target })
    set({ data: { ...get().data!, locale } })
  })
}
