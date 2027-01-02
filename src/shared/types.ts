export type Brand = { id: string; name: string }
export type Locale = 'en' | 'zh-CN'
export type SessionStatus =
  'unchecked' | 'signed-in' | 'browser-signed-in' | 'signed-out' | 'mismatch' | 'offline'
export type Account = {
  id: string
  platform: string
  label: string
  handle: string
  centerUrl?: string | null
  workId?: string
  instance?: string
  application?: string
  remark?: string
  pending?: string
  browserInstance?: string
  sessionStatus?: SessionStatus
  verifiedAt?: number
}
export type Draft = {
  id: string
  title: string
  body: string
  revision: number
  updated: number
  account: string | null
  source: string | null
  attachments: string[]
  reminder: number | null
}
export type Asset = { id: string; name: string; size: number; mime: string }
export type Profile = {
  revision: number
  id: string
  provider: string
  region: string
  model: string
  baseUrl: string
  protocol: string
}
export type JobStepStatus = 'pending' | 'running' | 'waiting-auth' | 'done' | 'failed'
export type JobStep = {
  key: string
  label: string
  status: JobStepStatus
  detail?: string
  at: number
}
export type ActiveJob = {
  id: string
  brand: string
  kind: 'publish' | 'draft' | 'verify' | 'watch' | 'discover' | 'reply' | 'open' | 'sync'
  account: string
  instance: string
  stage: 'queued' | 'running' | 'waiting-auth'
  startedAt: number
  step?: string
  detail?: string
  url?: string
  steps?: JobStep[]
}
export type AutomationBinding = {
  engine: string
  instance: string
  status: 'bound' | 'verified' | 'error'
  verifiedAt: number | null
}
export type Snapshot = {
  brands: Brand[]
  active: string
  locale: Locale
  trayMode: boolean
  automationBinding: AutomationBinding | null
  accounts: Account[]
  drafts: Draft[]
  media: Asset[]
  agentServices: Record<string, { port: number; model: string; revision: string }>
  profiles: Profile[]
}
export type BrowserStatus = {
  installation?: 'detected' | 'not-detected' | 'unknown'
  status: string
  instances: { id: string; name: string }[]
}
// DSphere forbids launching while the browser is open without a connection or its state is unclear.
export const launchHeld = (browser: BrowserStatus | null | undefined) =>
  !!browser &&
  !browser.instances.length &&
  (browser.status === 'browser-running-disconnected' || browser.status === 'browser-state-unknown')
export type Code =
  | 'invalid'
  | 'citation-stale'
  | 'stale'
  | 'forbidden'
  | 'duplicate'
  | 'empty'
  | 'storage'
  | 'size'
  | 'vault'
  | 'connection'
  | 'browser-incompatible'
  | 'browser-disconnected'
  | 'listing-open-unknown'
  | 'page-open-unknown'
  | 'page-open-failed'
  | 'douyin-profile-required'
  | 'douyin-id-unavailable'
  | 'douyin-account-mismatch'
  | 'reply-draft-invalid'
  | 'reply-context-missing'
  | 'reply-save-failed'
  | 'reply-unconfirmed'
  | 'reply-unavailable'
  | 'post-metrics-unavailable'
  | 'agent-unavailable'
  | 'compliance-blocked'
  | 'adapt-invalid'
  | 'video-image'
  | 'video-image-size'
  | 'character-image'
  | 'video-access'
  | 'video-response'
  | 'image-uncertain'
  | 'video-plan'
  | 'video-render'
  | 'video-tools'
  | 'video-trim'
  | 'delivery-locked'
  | 'schedule-past'
  | 'denied'
  | 'needs-auth'
  | 'unsupported'
  | 'timeout'
  | 'canceled'
  | 'unexpected'
export type PreviewProgress =
  { stage: 'preview' | 'preview-unavailable' } | { stage: 'frame'; jpeg: string; at: number }
export type OpenProgress =
  | {
      stage: 'queued' | 'detect' | 'launch' | 'access' | 'open' | 'confirm' | 'verify'
    }
  | { stage: 'verified'; status: SessionStatus }
  | PreviewProgress
export type AccountOpenEvent = {
  type: 'account-open'
  brand: string
  account: string
  requestId: string
  jobId: string
  progress: OpenProgress
}
export type AccountSyncPreviewEvent = Omit<AccountOpenEvent, 'type' | 'progress'> & {
  type: 'account-sync-preview'
  progress: PreviewProgress
}
export type ConfirmTone = 'primary' | 'danger' | 'warn'
export type ConfirmDetail = {
  imageId?: string
  label: string
  value: string
  mono?: boolean
  platform?: string
  tool?: string
  model?: string
  provider?: string
  browser?: boolean
}
export type ConfirmTarget = {
  label: string
  platform: string
  badge?: string
  meta?: string
  content?: string
  details?: ConfirmDetail[]
}
export type ConfirmPrompt = {
  title: string
  message?: string
  details?: ConfirmDetail[]
  targets?: ConfirmTarget[]
  preview?: string
  note?: string
  platform?: string
  tool?: string
  tone?: ConfirmTone
  confirmLabel: string
  cancelLabel?: string
}
export type Event =
  | AccountOpenEvent
  | AccountSyncPreviewEvent
  | { type: 'confirm'; id: string; prompt: ConfirmPrompt }
  | { type: 'changed'; brand: string }
  | { type: 'jobs'; jobs: ActiveJob[] }
  | { type: 'menu'; command: 'new' | 'save' | 'export' | 'close' | 'review' | 'locale' | 'settings' }
