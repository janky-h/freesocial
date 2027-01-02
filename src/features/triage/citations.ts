import type { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { requireThat } from '../../main/runtime/core/storage'

export const commentRef = z.strictObject({
  watchId: z.uuid(),
  commentKey: z.string().min(1).max(512),
  body: z.string().min(1).max(4000)
})
export const citation = commentRef.extend({
  url: z.string().min(1).max(2048),
  digest: z.string().length(64)
})

function evidence(db: DatabaseSync, brand: string, watchId: string, commentKey: string) {
  const r = db
    .prepare(
      `SELECT w.url,w.account,w.binding,c.author,c.body FROM watches w JOIN comments c ON c.watch=w.id
      WHERE w.brand=? AND w.kind='post' AND w.id=? AND c.key=?`
    )
    .get(brand, watchId, commentKey)
  requireThat(r, 'citation-stale')
  const digest = createHash('sha256')
    .update(JSON.stringify([brand, watchId, commentKey, r.account, r.url, r.binding, r.author, r.body]))
    .digest('hex')
  return { watchId, commentKey, body: String(r.body), url: String(r.url), digest }
}
export function readCitation(db: DatabaseSync, brand: string, item: z.infer<typeof commentRef>) {
  const current = evidence(db, brand, item.watchId, item.commentKey)
  requireThat(current.body === item.body, 'citation-stale')
  return current
}
export function attachCitations(
  db: DatabaseSync,
  brand: string,
  campaign: string,
  items: z.infer<typeof citation>[]
) {
  for (const item of items) {
    const current = readCitation(db, brand, item)
    requireThat(current.digest === item.digest && current.url === item.url, 'citation-stale')
    db.prepare(
      'INSERT INTO campaign_citations(brand,campaign,watch,thread,digest) VALUES(?,?,?,?,?)'
    ).run(brand, campaign, item.watchId, item.commentKey, item.digest)
  }
}
export function checkCitations(db: DatabaseSync, brand: string, campaign: string) {
  for (const r of db
    .prepare('SELECT watch,thread,digest FROM campaign_citations WHERE brand=? AND campaign=?')
    .all(brand, campaign)) {
    requireThat(
      evidence(db, brand, String(r.watch), String(r.thread)).digest === r.digest,
      'citation-stale'
    )
  }
}
