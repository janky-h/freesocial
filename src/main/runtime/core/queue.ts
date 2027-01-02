import type { ActiveJob } from '../../../shared/types'
import { traceEvent, traceSpan } from './trace'
import { Issue } from './storage'

export type QueueMeta = Omit<ActiveJob, 'stage' | 'startedAt'>

export class InstanceQueue {
  private chains = new Map<string, Promise<unknown>>()
  private active = new Map<string, { job: ActiveJob; abort: AbortController }>()
  constructor(private readonly notify: (jobs: ActiveJob[]) => void = () => {}) {}

  list(): ActiveJob[] {
    return [...this.active.values()].map((entry) => ({
      ...entry.job,
      ...(entry.job.steps ? { steps: entry.job.steps.map((s) => ({ ...s })) } : {})
    }))
  }

  update(
    id: string,
    patch: Partial<Pick<ActiveJob, 'stage' | 'step' | 'detail' | 'url' | 'steps'>>
  ): void {
    const entry = this.active.get(id)
    if (!entry) return
    if (patch.stage && patch.stage !== entry.job.stage) {
      if (patch.stage === 'waiting-auth') traceEvent('queue.waiting-auth')
      if (patch.stage === 'running') traceEvent('queue.running')
    }
    entry.job = { ...entry.job, ...patch }
    this.notify(this.list())
  }

  has(instance: string): boolean {
    for (const entry of this.active.values()) if (entry.job.instance === instance) return true
    return false
  }

  cancel(id: string): boolean {
    const entry = this.active.get(id)
    if (!entry) return false
    traceEvent('queue.cancel')
    entry.abort.abort()
    return true
  }

  cancelAll(): void {
    for (const entry of this.active.values()) entry.abort.abort()
  }

  enqueue<T>(
    meta: QueueMeta,
    parentSignal: AbortSignal,
    fn: (signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    return traceSpan(`queue.${meta.kind}`, () => this.schedule(meta, parentSignal, fn))
  }

  private schedule<T>(
    meta: QueueMeta,
    parentSignal: AbortSignal,
    fn: (signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    if (parentSignal.aborted) return Promise.reject(new Issue('canceled'))
    const controller = new AbortController()
    const combined = AbortSignal.any([parentSignal, controller.signal])
    const job: ActiveJob = { ...meta, stage: 'queued', startedAt: Date.now() }
    this.active.set(meta.id, { job, abort: controller })
    this.notify(this.list())

    const prior = this.chains.get(meta.instance) ?? Promise.resolve()
    const task = prior
      .catch(() => {})
      .then(async () => {
        if (combined.aborted) throw new Issue('canceled')
        const entry = this.active.get(meta.id)
        if (entry) {
          traceEvent('queue.running')
          entry.job = { ...entry.job, stage: 'running', startedAt: Date.now() }
          this.notify(this.list())
        }
        return await fn(combined)
      })
      .finally(() => {
        this.active.delete(meta.id)
        this.notify(this.list())
      })

    const tail = task.catch(() => {})
    this.chains.set(meta.instance, tail)
    void tail.finally(() => {
      if (this.chains.get(meta.instance) === tail) this.chains.delete(meta.instance)
    })
    return task
  }
}
