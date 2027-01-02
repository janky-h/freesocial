import { dueBriefings } from '../../../features/social/briefing'
import { pendingReads } from '../../../features/social/checkpoints'
import { traceError } from './trace'
import type { DatabaseSync } from 'node:sqlite'

export class Scheduler {
  private timer: ReturnType<typeof setInterval> | null = null
  private ticking = false
  private paused = false

  constructor(
    private readonly db: DatabaseSync,
    private readonly executeBrand: (brand: string) => Promise<boolean>,
    private readonly intervalMs = 30000
  ) {}

  isPaused(): boolean {
    return this.paused
  }

  setPaused(value: boolean): void {
    this.paused = value
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      void this.tick()
    }, this.intervalMs)
    if (typeof this.timer.unref === 'function') this.timer.unref()
  }

  stop(): void {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
  }

  dueBrands(now = Date.now()): string[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT brand FROM watches WHERE due<=? AND interval>0
         UNION
         SELECT DISTINCT brand FROM account_sync_schedules WHERE due<=?
         UNION
         SELECT DISTINCT brand FROM platform_trends WHERE enabled=1 AND interval_minutes>0 AND due<=? UNION SELECT brand FROM (${pendingReads}) WHERE due<=?`
      )
      .all(now, now, now, now) as Array<{ brand: string }>
    const deliveries = this.db
      .prepare(
        "SELECT brand FROM deliveries WHERE state='scheduled' AND due<=? GROUP BY brand ORDER BY MIN(due)"
      )
      .all(now)
    return [
      ...new Set([
        ...deliveries.map((row) => String(row.brand)),
        ...rows.map((r) => String(r.brand)),
        ...dueBriefings(this.db, now).map((p) => p.brand)
      ])
    ]
  }

  async tick(now = Date.now()): Promise<number> {
    if (this.ticking || this.paused) return 0
    this.ticking = true
    let processed = 0
    try {
      const brands = this.dueBrands(now)
      for (const brand of brands) {
        if (this.paused) break
        try {
          if (await this.executeBrand(brand)) processed++
        } catch (error) {
          traceError('scheduler.failed', error)
          // Individual delivery/watch failures persist their own state and error codes.
        }
      }
      return processed
    } catch (error) {
      traceError('scheduler.failed', error)
      throw error
    } finally {
      this.ticking = false
    }
  }
}
