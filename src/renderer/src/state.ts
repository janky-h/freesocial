import { create } from 'zustand'
import type { Draft, Snapshot, Code, BrowserStatus, ActiveJob, ConfirmPrompt } from '../../shared/types'
import type { Key, Input, Output } from '../../shared/api'
export type Page =
  | 'dashboard'
  | 'content'
  | 'queue'
  | 'schedule'
  | 'posts'
  | 'analytics'
  | 'trends'
  | 'inbox'
  | 'playbook'
  | 'playbooks'
  | 'accounts'
  | 'engines'
  | 'browser'
  | 'settings'
export type ContentTab = 'chats' | 'campaigns' | 'assets' | 'video'
export type CampaignPrefill = {
  title: string
  pillar?: string
  brief: string
  sourceUrl?: string
  citations?: Output<'triage.sources'>
  assetIds?: string[]
}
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
  'citation-stale': [
    'A cited comment changed or is missing. Review the questions in Inbox and create a new campaign.',
    '引用的评论已更改或缺失。请在评论收件箱核对问题并重新创建企划。'
  ],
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
  'compliance-blocked': [
    'A Brand Playbook rule blocks this copy. Edit the flagged wording and try again.',
    '品牌大脑规则阻止了这段文案。请修改被标记的内容后重试。'
  ],
  'video-image': [
    'Choose a valid PNG, JPEG or WebP. Each side must be 300–6,000 px with a width-to-height ratio of 0.4–2.5.',
    '请选择有效的 PNG、JPEG 或 WebP。宽高各为 300–6000 像素，宽高比为 0.4–2.5。'
  ],
  'character-image': [
    'Choose a PNG, JPEG or WebP over 14 px on each side, up to 36 megapixels, with an aspect ratio between 1:16 and 16:1.',
    '请选择宽高均大于 14 像素、总像素不超过 3600 万、宽高比在 1:16 至 16:1 之间的 PNG、JPEG 或 WebP 图片。'
  ],
  'video-image-size': [
    'Use images under 30 MB each. The whole encoded request must fit within 64 MB. Remove an image or use smaller files.',
    '每张图片须小于 30 MB，编码后的请求总量不能超过 64 MB。请移除图片或使用较小的文件。'
  ],
  'video-access': [
    'Check the regional API key, model access and quota in Video models.',
    '请在视频模型设置中检查区域、密钥、模型权限和额度。'
  ],
  'image-uncertain': [
    'No verified image was saved. Check the provider’s generation and billing records before trying again.',
    '未能保存经验证的图片。请先在服务商控制台核对生成及计费记录。'
  ],
  'video-response': [
    'Could not verify the video task or media. Check the task again without submitting a new request.',
    '未能验证任务或视频。请重新查询原任务，切勿重复提交。'
  ],
  'video-plan': [
    'The storyboard was invalid. Review the script or plan shots manually.',
    '分镜格式无效，请检查脚本或手动分镜。'
  ],
  'video-render': [
    'Could not encode this cut. Check the media and local codecs. Earlier renders are unchanged.',
    '编码失败，请检查素材和本地编码器。已有成片不受影响。'
  ],
  'video-tools': [
    'Local encoding tools are unavailable. Check the setup instructions in Review.',
    '本地编码工具不可用，请查看成片页的配置说明。'
  ],
  'video-trim': [
    'A trim exceeds the clip length. Shorten the shot or start earlier.',
    '裁剪超出片段长度，请缩短镜头或提前起点。'
  ],
  'adapt-invalid': [
    'The engine did not return usable copy. Your text is unchanged. Try again or edit it yourself.',
    '引擎未返回可用文案，原有内容未改动。请重试或手动编辑。'
  ],
  'delivery-locked': [
    'This post is already queued, unconfirmed or published. Check it in Publish Queue.',
    '这条内容已在队列中、结果待核实或已发布。请在发布队列中查看。'
  ],
  'schedule-past': ['Choose a time in the future.', '请选择将来的时间。'],
  'listing-open-unknown': [
    'DSphere lost the account listing while opening it. No new count was saved. Check for an open listing tab and retry when DSphere is stable.',
    '打开账号作品列表时 DSphere 连接中断。未保存新数据。请检查已打开的列表标签页，待连接稳定后重试。'
  ],
  'page-open-unknown': [
    'DSphere Browser couldn’t confirm whether the page opened. Check for an open tab before trying again.',
    'DSphere 浏览器无法确认页面是否已打开。请检查已打开的标签页后再重试。'
  ],
  'browser-disconnected': [
    'The selected DSphere Browser disconnected before the page opened. Wait for it to come online and try again.',
    '打开页面前，所选 DSphere 浏览器已断开连接。请等待浏览器重新上线后重试。'
  ],
  'douyin-profile-required': [
    'This browser session is shared. Sync and confirm this Douyin profile in Account Center before syncing posts.',
    '多个账号共用此浏览器会话。请先在账号中心同步并确认此抖音账号的资料，再同步作品。'
  ],
  'douyin-id-unavailable': [
    'FreeSocial could not read a unique Douyin ID. Check that your profile is visible in DSphere Browser, then try again.',
    '未能读取唯一的抖音号。请在 DSphere 浏览器中确认个人主页已正常显示，然后重试。'
  ],
  'douyin-account-mismatch': [
    'A different Douyin account is signed in. Switch to the selected account in DSphere Browser, then try again.',
    '当前登录的抖音账号与所选账号不符。请在 DSphere 浏览器中切换到所选账号后重试。'
  ],
  'reply-draft-invalid': [
    'The engine returned an empty or invalid draft. Try again or write a reply of up to 1,000 characters.',
    '引擎返回的草稿为空或无效。请重试或手动填写不超过 1000 字的回复。'
  ],
  'reply-context-missing': [
    'No saved post text is available. Sync posts or write the reply yourself.',
    '没有已保存的作品内容。请先同步作品或手动填写回复。'
  ],
  'reply-save-failed': [
    'The reply was verified in DSphere. Mark the comment read manually. Do not send it again.',
    '已在 DSphere 核验回复。请手动将评论标为已读，勿重复发送。'
  ],
  'reply-unconfirmed': [
    'Could not confirm delivery. Check this thread in DSphere before replying again.',
    '尚未确认回复是否已发送。请先在 DSphere 中查看该评论，避免重复回复。'
  ],
  'reply-unavailable': [
    'Could not verify this comment or its reply box. Refresh the post or reply directly in DSphere.',
    '无法核实这条评论或其回复框。请刷新作品或在 DSphere 中直接回复。'
  ],
  'post-metrics-unavailable': [
    'Weixin didn’t expose engagement on the article or a matching count in the recent posts list. Previous readings are unchanged.',
    '微信文章未显示互动数据，近期作品列表中也没有匹配的计数。已保留之前的数据。'
  ],
  'page-open-failed': [
    'DSphere Browser could not open this page. Check the address and account access.',
    'DSphere 浏览器无法打开此页面。请检查网址和账号权限。'
  ],
  'browser-incompatible': [
    'FreeSocial couldn’t verify a compatible DSphere Browser connector. Install a supported connector or update FreeSocial, then try again.',
    'FreeSocial 未找到可验证的兼容 DSphere 浏览器连接组件。请安装支持的连接组件或更新 FreeSocial 后重试。'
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
  contentTab: ContentTab
  campaignPrefill: CampaignPrefill | null
  campaignFocus: string
  jobFocus: string
  accountCenterId: string
  selectedPost?: { account: string; key: string }
  engineTab: 'local' | 'providers' | 'video'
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
  contentTab: 'chats',
  campaignPrefill: null,
  campaignFocus: '',
  jobFocus: '',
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
export const errorMessage = (code: Code) => t(...(messages[code] || messages.unexpected))
export function errorText(e: unknown): { code: Code; message: string } {
  const raw = e instanceof Error ? (e.message as Code) : 'unexpected'
  const pair = messages[raw]
  return { code: pair ? raw : 'unexpected', message: errorMessage(raw) }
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
    notify(errorMessage(code), code !== 'canceled')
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
    notify(errorMessage(code), code !== 'canceled')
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
export function go(page: Page, engineTab?: 'local' | 'providers' | 'video') {
  set({ page, accountCenterId: '', selectedPost: undefined, ...(engineTab ? { engineTab } : {}) })
}
export function openCampaignFromIdea(prefill: CampaignPrefill) {
  set({
    page: 'content',
    contentTab: 'campaigns',
    campaignPrefill: prefill,
    accountCenterId: '',
    selectedPost: undefined
  })
}
export function openCampaign(id: string) {
  set({
    page: 'content',
    contentTab: 'campaigns',
    campaignFocus: id,
    queueDraft: emptyQueueDraft(),
    accountCenterId: '',
    selectedPost: undefined
  })
}
export function openJob(id: string) {
  set({ page: 'queue', jobFocus: id, accountCenterId: '', selectedPost: undefined })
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
      selectedPost: undefined,
      profile: data.automationBinding?.engine || '',
      queueDraft: emptyQueueDraft(),
      campaignFocus: '',
      jobFocus: '',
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
