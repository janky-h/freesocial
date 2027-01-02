import type { z } from 'zod'
import type { commands } from '../main/runtime/composition'
import type { Code, Event } from './types'
export type Key = keyof typeof commands
export type Input<K extends Key> = z.input<(typeof commands)[K]['schema']>
export type Output<K extends Key> = Awaited<ReturnType<(typeof commands)[K]['invoke']>>
export type Reply<T> = { ok: true; result: T } | { ok: false; error: Code }
export interface Bridge {
  call: <K extends Key>(op: K, data: Input<K>) => Promise<Reply<Output<K>>>
  on: (fn: (event: Event) => void) => () => void
  respondConfirm: (id: string, accepted: boolean) => void
  cancel: (jobId?: string) => void
  dirty: (flag: boolean) => void
  close: () => void
}
declare global {
  interface Window {
    social: Bridge
  }
  const __BUILD__: string
}
