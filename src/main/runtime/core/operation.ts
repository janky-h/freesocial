import type { siteFor } from '../../../features/social'
import type { Session, Approval } from '../../../features/social/ports'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type {
  AccountOpenEvent,
  AccountSyncPreviewEvent,
  BrowserStatus,
  Locale
} from '../../../shared/types'
import { requireThat } from './storage'
import type { LocalLaunch } from '../../../features/setup/launch'
import type { AgentModelsResult } from '../../../features/setup/models'
import type { InstanceQueue } from './queue'
export type Ports = {
  site: typeof siteFor
  session: Session
  accountSyncPreview?: (event: AccountSyncPreviewEvent) => void
  accountOpenProgress?: (event: AccountOpenEvent) => void
  approve: (a: Approval) => Promise<boolean>
  agentPaths: (signal: AbortSignal, id: string) => Promise<string[]>
  agentModels?: (id: string) => Promise<AgentModelsResult>
  planAgent: (signal: AbortSignal, launch: LocalLaunch, prompt: string, key?: string) => Promise<string>
  work: (
    signal: AbortSignal,
    instance: string,
    op: 'list' | 'get' | 'open' | 'update' | 'create' | 'options.get' | 'operations.get',
    args: Record<string, unknown>,
    key?: string
  ) => Promise<unknown>
  confirmWork: (value: string, platform: string) => Promise<boolean>
  selectFolder: () => Promise<string | undefined>
  decodeImage?: (bytes: Buffer) => { width: number; height: number }
  selectMedia: () => Promise<string | undefined>
  selectChatFiles?: () => Promise<string[]>
  sessionsDir: string
  openPath?: (path: string) => Promise<void>
  saveSecret: (id: string, key: string) => void
  readSecret: (id: string) => string
  deleteSecret: (id: string) => void
  detect: (signal: AbortSignal) => Promise<BrowserStatus>
  launchBrowser?: (signal: AbortSignal) => Promise<BrowserStatus>
  confirm: (action: 'generate' | 'test', host: string, model: string) => Promise<boolean>
}
export type Context = {
  schedulesPaused?: () => boolean
  db: DatabaseSync
  active: string
  locale: Locale
  ports: Ports
  signal: AbortSignal
  queue: InstanceQueue
  changed: () => void
}
export const id = z.uuid()
export const scope = { brand: id }
export const briefKey = { ...scope, id, revision: z.number().int().positive() }
export function operation<S extends z.ZodType, R>(
  schema: S,
  run: (c: Context, input: z.output<S>) => R,
  { timeoutMs = 300_000 }: { timeoutMs?: number } = {}
) {
  return {
    schema,
    timeoutMs,
    invoke(c: Context, payload: unknown): R {
      const v = schema.safeParse(payload)
      requireThat(v.success)
      if (v.data && typeof v.data === 'object' && 'brand' in v.data)
        requireThat(v.data.brand === c.active, 'forbidden')
      c.signal.throwIfAborted()
      return run(c, v.data)
    }
  }
}
