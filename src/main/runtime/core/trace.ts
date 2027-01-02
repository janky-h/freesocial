import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { Method } from '../../../features/social/ports'
import type { Key } from '../../../shared/api'
import type { ActiveJob, JobStepStatus } from '../../../shared/types'
import type { Ports } from './operation'
import { Issue } from './storage'

// Only internal names belong here. Never accept arbitrary context objects from callers.
type Span =
  | `ipc.${Key}`
  | `scheduler.${Key}`
  | `queue.${ActiveJob['kind']}`
  | `dsphere.${Method | 'connect' | 'instances' | 'launch'}`
  | `work.${Parameters<Ports['work']>[2]}`
  | 'agent.run'
  | 'provider.request'
const deliverySteps = [
  'prepare',
  'open',
  'auth-wait',
  'composer',
  'upload',
  'title',
  'compose',
  'submit',
  'verify',
  'complete',
  'error'
] as const
type Event =
  | `delivery.${(typeof deliverySteps)[number]}.${JobStepStatus}`
  | 'app.owner'
  | 'app.drain'
  | 'app.quit'
  | 'app.startup-failed'
  | 'database.open'
  | 'renderer.ready'
  | 'renderer.load-failed'
  | 'renderer.gone'
  | 'renderer.unresponsive'
  | 'renderer.responsive'
  | 'renderer.error'
  | 'renderer.preload-failed'
  | 'ipc.rejected'
  | 'scheduler.rejected'
  | 'scheduler.failed'
  | 'queue.running'
  | 'queue.waiting-auth'
  | 'queue.cancel'
  | 'runtime.cancel-all'
  | 'provider.response'
  | 'work.retry'
  | 'dsphere.missing'
  | 'dsphere.unsupported'
  | 'dsphere.untrusted'
  | 'browser.online'
  | 'browser.offline'
  | 'browser.disconnected'
  | 'browser.unavailable'
  | 'browser.not-installed'

type Scope = { traceId: string; spanId: number; parentId?: number }
const context = new AsyncLocalStorage<Scope>()
let nextId = 0
let sink: ((line: string) => void) | undefined

export function setTraceSink(write?: (line: string) => void) {
  sink = write
}

function failure(error: unknown) {
  if (error instanceof Issue) return error.code
  if (error instanceof Error) {
    if (error.name === 'AbortError') return 'canceled'
    if (error.name === 'TimeoutError') return 'timeout'
    if (error instanceof SyntaxError) return 'syntax'
    if (error instanceof TypeError) return 'type'
    if ('code' in error && error.code === 'ERR_SQLITE_ERROR') return 'sqlite'
  }
  return 'unexpected'
}

function emit(
  event: Span | Event,
  phase: 'start' | 'end' | 'error' | 'event',
  start?: number,
  error?: unknown,
  status?: number
) {
  if (!sink) return
  try {
    sink(
      JSON.stringify({
        time: new Date().toISOString(),
        ...context.getStore(),
        event,
        phase,
        durationMs: start === undefined ? undefined : Math.round(performance.now() - start),
        error: phase === 'error' ? failure(error) : undefined,
        status: Number.isInteger(status) ? status : undefined
      })
    )
  } catch {
    // A diagnostic failure must never change an operation's result.
  }
}

export function traceEvent(event: Event, status?: number) {
  emit(event, 'event', undefined, undefined, status)
}

export function traceDeliveryStep(key: string, status: JobStepStatus) {
  if (!sink) return
  const step = deliverySteps.find((name) => name === key)
  if (step) traceEvent(`delivery.${step}.${status}`)
}

export function traceError(event: Event, error: unknown) {
  emit(event, 'error', undefined, error)
}

export function traceSpan<T>(event: Span, run: () => T | Promise<T>): Promise<T> {
  if (!sink) return Promise.resolve(run())
  const parent = context.getStore()
  const scope = { traceId: parent?.traceId ?? randomUUID(), spanId: ++nextId, parentId: parent?.spanId }
  return context.run(scope, async () => {
    const start = performance.now()
    emit(event, 'start')
    try {
      const result = await run()
      emit(event, 'end', start)
      return result
    } catch (error) {
      emit(event, 'error', start, error)
      throw error
    }
  })
}
