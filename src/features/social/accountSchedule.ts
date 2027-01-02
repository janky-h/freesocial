import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { id, scope, type Context } from '../../main/runtime/core/operation'
import { Issue, requireThat } from '../../main/runtime/core/storage'
import { centerPreset, syncIntervals } from '../../shared/accountCenter'
import { centerAddress, profileDetails, readProfile } from './accountCenter'
import type { Link } from './index'
import type { SessionStatus } from '../../shared/types'

export const scheduleInput = z.strictObject({
  ...scope,
  id,
  minutes: z.literal(syncIntervals),
  revision: id.nullable(),
  reference: id.nullable(),
  instance: z.string().nullable(),
  workId: z.string().nullable()
})
export type Schedule = {
  brand: string
  id: string
  revision: string
  minutes: (typeof syncIntervals)[number]
  reference: string | null
  instance: string
  work_id: string
  url: string
  due: number | null
  last_attempt: number | null
  error: string | null
}
export function scheduleFor(c: Context, brand: string, account: string) {
  const row = c.db
    .prepare('SELECT * FROM account_sync_schedules WHERE brand=? AND id=?')
    .get(brand, account) as Schedule | undefined
  return row
    ? {
        revision: row.revision,
        minutes: row.minutes,
        due: row.due,
        lastAttempt: row.last_attempt,
        error: row.error
      }
    : null
}
export function setSchedule(c: Context, a: z.infer<typeof scheduleInput>, link?: Link) {
  requireThat((scheduleFor(c, a.brand, a.id)?.revision ?? null) === a.revision, 'stale')
  if (a.minutes === 0) {
    c.db.prepare('DELETE FROM account_sync_schedules WHERE brand=? AND id=?').run(a.brand, a.id)
  } else {
    requireThat(link && link.instance === a.instance && link.accountId === (a.workId ?? ''), 'stale')
    const url = centerAddress(c, a.brand, a.id, link.platform)
    if (url === centerPreset(link.platform))
      requireThat(a.reference && readProfile(c, a.brand, a.id)?.sample === a.reference, 'stale')
    else requireThat(a.reference === null)
    c.db
      .prepare(
        `INSERT INTO account_sync_schedules(brand,id,revision,minutes,instance,work_id,url,reference,due)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(brand,id) DO UPDATE SET
      revision=excluded.revision,minutes=excluded.minutes,instance=excluded.instance,work_id=excluded.work_id,
      url=excluded.url,reference=excluded.reference,due=excluded.due,error=NULL,last_attempt=NULL`
      )
      .run(
        a.brand,
        a.id,
        randomUUID(),
        a.minutes,
        link.instance,
        link.accountId,
        url,
        a.reference,
        Date.now() + a.minutes * 60000
      )
  }
  if (a.revision) c.queue.cancel('account-auto:' + a.revision)
  c.changed()
  return scheduleFor(c, a.brand, a.id)
}

export function assertCurrent(c: Context, row: Schedule) {
  requireThat(scheduleFor(c, row.brand, row.id)?.revision === row.revision, 'stale')
}

export function verifyScheduledProfile(
  c: Context,
  row: Schedule,
  details: z.infer<typeof profileDetails>,
  observedIdentity: boolean,
  session: SessionStatus
) {
  assertCurrent(c, row)
  verifyReference(c, row, details, observedIdentity, session)
}
export function verifyReference(
  c: Context,
  row: Pick<Schedule, 'brand' | 'id' | 'reference'>,
  details: z.infer<typeof profileDetails>,
  observedIdentity: boolean,
  session: SessionStatus
) {
  const stored = c.db
    .prepare(`SELECT details FROM account_profiles WHERE brand=? AND id=? AND sample=? AND accepted=1`)
    .get(row.brand, row.id, row.reference)
  requireThat(stored, 'stale')
  const reference = profileDetails.parse(JSON.parse(String(stored.details)))
  const current = readProfile(c, row.brand, row.id)?.details
  requireThat(
    current && reference.publicId === current.publicId && reference.publicId === details.publicId,
    'stale'
  )
  requireThat(session !== 'mismatch', 'stale')
  requireThat(session === 'signed-in' || session === 'browser-signed-in', 'needs-auth')
  // A configured fallback ID is not evidence of the identity visible on the page.
  if (!observedIdentity)
    requireThat(
      session === 'signed-in' &&
        details.name &&
        details.name === reference.name &&
        details.name === current.name,
      'stale'
    )
}

export async function runScheduledSync(c: Context, row: Schedule, run: () => Promise<SessionStatus>) {
  const now = Date.now()
  // Claim once even if two scheduler ticks overlap. Missed periods produce a single read.
  const claimed = c.db
    .prepare(
      `UPDATE account_sync_schedules SET last_attempt=?,due=?
    WHERE brand=? AND id=? AND revision=? AND due=? AND due<=?`
    )
    .run(now, now + row.minutes * 60000, row.brand, row.id, row.revision, row.due, now)
  if (!claimed.changes) return false
  let error: string | null = null
  try {
    const status = await run()
    if (status !== 'signed-in' && status !== 'browser-signed-in') error = status
  } catch (e) {
    error = e instanceof Issue ? e.code : c.signal.aborted ? 'canceled' : 'connection'
  }
  const pause = error === 'stale' || error === 'denied' || error === 'unsupported'
  c.db
    .prepare(
      `UPDATE account_sync_schedules SET error=?,due=?
    WHERE brand=? AND id=? AND revision=? AND last_attempt=?`
    )
    .run(error, pause ? null : Date.now() + row.minutes * 60000, row.brand, row.id, row.revision, now)
  c.changed()
  return true
}
