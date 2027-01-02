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
  kind: 'publish' | 'draft' | 'verify' | 'watch' | 'discover' | 'reply' | 'open'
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
export type Code =
  | 'invalid'
  | 'stale'
  | 'forbidden'
  | 'duplicate'
  | 'empty'
  | 'storage'
  | 'size'
  | 'vault'
  | 'connection'
  | 'agent-unavailable'
  | 'denied'
  | 'needs-auth'
  | 'unsupported'
  | 'timeout'
  | 'canceled'
  | 'unexpected'
export type OpenProgress =
  | {
      stage:
        | 'queued'
        | 'detect'
        | 'launch'
        | 'access'
        | 'open'
        | 'confirm'
        | 'preview'
        | 'preview-unavailable'
        | 'verify'
    }
  | { stage: 'verified'; status: SessionStatus }
  | { stage: 'frame'; jpeg: string; at: number }
export type AccountOpenEvent = {
  type: 'account-open'
  brand: string
  account: string
  requestId: string
  jobId: string
  progress: OpenProgress
}
export type Event =
  | AccountOpenEvent
  | { type: 'changed'; brand: string }
  | { type: 'jobs'; jobs: ActiveJob[] }
  | { type: 'menu'; command: 'new' | 'save' | 'export' | 'close' | 'review' | 'locale' }
