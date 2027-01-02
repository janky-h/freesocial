import type { DatabaseSync } from 'node:sqlite'
import type { Context } from '../../main/runtime/core/operation'
import { Issue, requireThat, transaction } from '../../main/runtime/core/storage'
export const windows = [
  { label: '+2h', hours: 2, grace: 0.5 },
  { label: '+24h', hours: 24, grace: 2 },
  { label: '+72h', hours: 72, grace: 6 },
  { label: '+7d', hours: 168, grace: 6 }
] as const
export const hour = 3600000

export function scheduleCheckpoints(db: DatabaseSync, brand: string, account: string) {
  const insert = db.prepare(`INSERT OR IGNORE INTO checkpoints(delivery,hours,due,expires)
 SELECT r.delivery, ?, r.verified_at+?,r.verified_at+? FROM post_receipts r
 JOIN deliveries d ON d.id=r.delivery AND d.binding=r.binding AND d.state='verified' AND d.mode='publish'
 JOIN read_grants g ON g.brand=d.brand AND g.account=d.account AND g.binding=r.binding
 WHERE d.brand=? AND d.account=? AND r.verified_at+?>?`)
  const now = Date.now()
  for (const { hours, grace } of windows) {
    const expiry = (hours + grace) * hour
    insert.run(hours, hours * hour, expiry, brand, account, expiry, now)
  }
}

export function sampleReader(db: DatabaseSync) {
  const read = db.prepare(`SELECT s.id,s.at,s.metrics,s.partial FROM post_receipts r
 JOIN deliveries d ON d.id=r.delivery AND d.state='verified' AND d.mode='publish' AND d.binding=r.binding
 JOIN watches w ON w.id=r.watch AND w.kind='post' AND w.account=d.account AND w.brand=d.brand AND w.url=d.reference
 JOIN samples s ON s.watch=w.id AND s.url=w.url AND s.instance=d.instance AND s.source='dsphere-agent' AND s.revision<>''
 JOIN sample_scope b ON b.sample=s.id AND b.binding=r.binding
 WHERE r.delivery=? AND s.at>=? AND s.at<? AND s.at<=? ORDER BY s.at,s.id LIMIT 1`)
  return (delivery: string, start: number, end: number, now: number) =>
    read.get(delivery, start, end, now) as
      { id: string; at: number; metrics: string; partial: number } | undefined
}

type Due = {
  delivery: string
  watch: string
  brand: string
  account: string
  binding: string
  instance: string
  engine: string
  identity: string
  grant_id: string
  hours: number
  expires: number
  verified_at: number
  attempts: number
  url: string
}
export const pendingReads = `SELECT d.brand,d.account,r.delivery,r.watch,r.verified_at,p.due,p.hours,p.expires,p.attempts,w.url,
 g.binding,g.engine,g.identity,g.grant_id,g.instance,g.last_run
 FROM checkpoints p JOIN post_receipts r ON r.delivery=p.delivery
 JOIN deliveries d ON d.id=r.delivery AND d.binding=r.binding AND d.state='verified' AND d.mode='publish'
 JOIN watches w ON w.id=r.watch AND w.account=d.account AND w.brand=d.brand AND w.kind='post' AND w.url=d.reference
 JOIN read_grants g ON g.brand=d.brand AND g.account=d.account AND g.binding=r.binding AND g.instance=d.instance
 WHERE p.state='pending' AND g.paused IS NULL`
export function dueCheckpoint(c: Context, brand: string, now: number) {
  return c.db
    .prepare(
      pendingReads + ' AND d.brand=? AND p.due<=? ORDER BY g.last_run,p.expires,r.delivery LIMIT 1'
    )
    .get(brand, now) as Due | undefined
}
export function revokeReads(c: Context, brand: string, account: string) {
  c.db.prepare('DELETE FROM read_grants WHERE brand=? AND account=?').run(brand, account)
  c.db
    .prepare(
      `UPDATE checkpoints SET state='paused',error='canceled' WHERE state IN ('pending','reading')
 AND delivery IN (SELECT id FROM deliveries WHERE brand=? AND account=?)`
    )
    .run(brand, account)
}
export async function claimRead(
  c: Context,
  item: Due,
  collect: (check: () => void) => Promise<(now: number) => void>
) {
  const { db } = c
  const { delivery, hours, grant_id, expires, verified_at, account, brand } = item
  const start = verified_at + hours * hour
  const match = sampleReader(db)
  const granted = () =>
    !!db
      .prepare('SELECT 1 FROM read_grants WHERE brand=? AND account=? AND grant_id=?')
      .get(brand, account, grant_id)
  const claimed = transaction(db, () => {
    if (!granted()) return false
    const now = Date.now()
    if (
      !db
        .prepare(
          "UPDATE checkpoints SET state='reading' WHERE delivery=? AND hours=? AND state='pending' AND due<=?"
        )
        .run(delivery, hours, now).changes
    )
      return false
    db.prepare('UPDATE read_grants SET last_run=? WHERE grant_id=?').run(now, grant_id)
    return true
  })
  if (!claimed) return false
  const check = () => {
    c.signal.throwIfAborted()
    requireThat(!c.schedulesPaused?.(), 'canceled')
    requireThat(granted(), 'stale')
    requireThat(Date.now() >= start && Date.now() < expires, 'timeout')
  }
  const commit = (save?: (now: number) => void) =>
    transaction(db, () => {
      requireThat(granted(), 'stale')
      const now = Date.now()
      let sample = match(delivery, start, expires, now)
      if (!sample && now < expires) {
        if (!save) return false
        check()
        save(now)
        sample = match(delivery, start, expires, now)
        requireThat(sample, 'storage')
      }
      requireThat(
        db
          .prepare(
            "UPDATE checkpoints SET state=?,sample=?,error=NULL WHERE delivery=? AND hours=? AND state='reading'"
          )
          .run(sample ? 'saved' : 'missed', sample?.id ?? null, delivery, hours).changes,
        'stale'
      )
      return true
    })
  try {
    if (commit()) return true
    check()
    db.prepare('UPDATE checkpoints SET attempts=attempts+1 WHERE delivery=? AND hours=?').run(
      delivery,
      hours
    )
    const save = await collect(check)
    return commit(save)
  } catch (error) {
    if (!granted()) return false
    const code = error instanceof Issue ? error.code : 'canceled'
    const now = Date.now()
    const retry =
      (code === 'connection' || code === 'timeout') && item.attempts === 0 && now + 60000 < expires
    const pause = !retry && now < expires
    db.prepare(
      `UPDATE checkpoints SET state=?,error=?,due=? WHERE delivery=? AND hours=? AND state='reading'`
    ).run(retry ? 'pending' : pause ? 'paused' : 'missed', code, now + 60000, delivery, hours)
    if (pause) db.prepare('UPDATE read_grants SET paused=? WHERE grant_id=?').run(code, grant_id)
    if (pause)
      db.prepare(
        `UPDATE checkpoints SET state='paused',error=? WHERE state='pending' AND delivery IN (SELECT id FROM deliveries WHERE brand=? AND account=? AND binding=?)`
      ).run(code, brand, account, item.binding)
    return true
  } finally {
    c.changed()
  }
}
