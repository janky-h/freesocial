export type Method =
  | 'agent.work.state'
  | 'wizard.cancel'
  | 'wizard.choose'
  | 'execution.run'
  | 'execution.wait'
  | 'execution.stop'
  | 'artifacts.list'
  | 'artifact.read'
  | 'upload'
  | 'page.open'
  | 'page.focus'
  | 'pages.list'
  | 'page.observe'
  | 'page.script'
  | 'page.visual.observe'
  | 'page.markdown'
  | 'page.find'
  | 'page.action'
  | 'page.actions'
  | 'page.wait'
  | 'wizard.collect'
  | 'agent.work.finish'
  | 'agent.work.step'
  | 'workflows.list'
  | 'browser.sessions.list'
  | 'site.knowledge.record'
export type Invoke = (
  method: Method,
  payload: Record<string, unknown>,
  key?: string,
  deadline?: AbortSignal
) => Promise<unknown>
export type Session = <T>(
  signal: AbortSignal,
  instance: string,
  run: (invoke: Invoke) => Promise<T>
) => Promise<T>
export type ApprovalTarget = {
  label: string
  platform: string
  mode?: 'publish' | 'draft'
  schedule?: string
  review?: {
    content: string
    media: string[]
    engine: string
    engineKey: string
    model?: { model: string; provider: string }
    instance: string
  }
}
export type Approval = {
  batch?: { shot: number; description: string; image?: import('../../shared/video').ReferenceImage }[]
  characters?: import('../../shared/video').ReferenceImage[]
  images?: import('../../shared/video').ReferenceImage[]
  commentAuthor?: string
  postSource?: 'published' | 'listing' | 'excerpt'
  model?: { model: string; provider: string }
  purpose:
    | 'publish'
    | 'draft'
    | 'watch'
    | 'sync'
    | 'start'
    | 'agent'
    | 'reply'
    | 'reply-draft'
    | 'adapt'
    | 'storyboard'
    | 'video-take'
    | 'video-image'
    | 'video-batch'
  target: string
  destination: string
  description: string
  engine: string
  platform?: string
  engineKey?: string
  summary?: {
    source?: string
    targets?: ApprovalTarget[]
    preview?: string
  }
}
