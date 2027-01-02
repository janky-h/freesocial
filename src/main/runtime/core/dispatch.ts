import type { DatabaseSync } from 'node:sqlite'
import { commands } from '../composition'
import { Issue, pref } from './storage'
import type { Context, Ports } from './operation'
import type { Key, Reply } from '../../../shared/api'
import type { ActiveJob, Code, Locale } from '../../../shared/types'
import { InstanceQueue } from './queue'
import { traceError, traceEvent, traceSpan } from './trace'
import { z } from 'zod'
const request = z.strictObject({ v: z.literal(1), op: z.string().max(80), data: z.unknown() })
const errorCode = (e: unknown): Code =>
  e instanceof Issue
    ? e.code
    : e instanceof Error && e.name === 'TimeoutError'
      ? 'timeout'
      : e instanceof Error && e.name === 'AbortError'
        ? 'canceled'
        : 'storage'
export class Runtime {
  readonly state: Context
  readonly queue: InstanceQueue
  private lifetime = new AbortController()
  private running = new Set<AbortController>()
  cancel(jobId?: string) {
    if (jobId) {
      this.queue.cancel(jobId)
      return
    }
    traceEvent('runtime.cancel-all')
    this.queue.cancelAll()
    for (const task of this.running) task.abort()
  }
  constructor(
    db: DatabaseSync,
    ports: Ports,
    private readonly onChanged: (brand: string) => void,
    locale: Locale = 'en',
    onJobs: (jobs: ActiveJob[]) => void = () => {}
  ) {
    const stored = pref(db, 'locale')
    this.queue = new InstanceQueue(onJobs)
    this.state = {
      db,
      ports,
      queue: this.queue,
      locale: stored === 'zh-CN' || stored === 'en' ? stored : locale,
      active: pref(db, 'active') ?? '',
      signal: this.lifetime.signal,
      changed: () => this.onChanged(this.state.active)
    }
  }
  async drain() {
    while (this.running.size) await new Promise((resolve) => setTimeout(resolve, 25))
  }
  dispose() {
    this.queue.cancelAll()
    this.lifetime.abort()
  }
  async dispatchForBrand<K extends Key>(brand: string, op: K, data: unknown): Promise<Reply<unknown>> {
    if (this.lifetime.signal.aborted) return { ok: false, error: 'canceled' }
    const task = new AbortController()
    this.running.add(task)
    try {
      if (!Object.hasOwn(commands, op)) {
        traceError('scheduler.rejected', new Issue('forbidden'))
        return { ok: false, error: 'forbidden' }
      }
      const c = Object.create(this.state) as Context
      Object.defineProperties(c, {
        active: { value: brand, enumerable: true },
        locale: {
          get: () => this.state.locale,
          set: (v: Locale) => {
            this.state.locale = v
          }
        },
        changed: { value: () => this.onChanged(brand) },
        signal: {
          value: AbortSignal.any([
            this.lifetime.signal,
            task.signal,
            AbortSignal.timeout(commands[op as Key].timeoutMs)
          ])
        }
      })
      const result = await traceSpan<unknown>(`scheduler.${op}`, () => commands[op].invoke(c, data))
      return { ok: true, result }
    } catch (e) {
      return { ok: false, error: errorCode(e) }
    } finally {
      this.running.delete(task)
    }
  }
  async dispatch(raw: unknown): Promise<Reply<unknown>> {
    if (this.lifetime.signal.aborted) return { ok: false, error: 'canceled' }
    const task = new AbortController()
    this.running.add(task)
    try {
      const parsed = request.safeParse(raw)
      if (!parsed.success) {
        traceError('ipc.rejected', new Issue('invalid'))
        return { ok: false, error: 'invalid' }
      }
      const { op, data } = parsed.data
      if (!Object.hasOwn(commands, op)) {
        traceError('ipc.rejected', new Issue('forbidden'))
        return { ok: false, error: 'forbidden' }
      }
      const c = Object.create(this.state) as Context
      Object.defineProperties(c, {
        active: {
          get: () => this.state.active,
          set: (v: string) => {
            this.state.active = v
          }
        },
        locale: {
          get: () => this.state.locale,
          set: (v: Locale) => {
            this.state.locale = v
          }
        },
        signal: {
          value: AbortSignal.any([
            this.lifetime.signal,
            task.signal,
            AbortSignal.timeout(commands[op as Key].timeoutMs)
          ])
        }
      })
      const result = await traceSpan<unknown>(`ipc.${op as Key}`, () =>
        commands[op as Key].invoke(c, data)
      )
      return { ok: true, result }
    } catch (e) {
      return { ok: false, error: errorCode(e) }
    } finally {
      this.running.delete(task)
    }
  }
}
