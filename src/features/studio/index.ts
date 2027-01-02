import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { id, operation, scope } from '../../main/runtime/core/operation'
import { requireThat, transaction } from '../../main/runtime/core/storage'
import type { Draft } from '../../shared/types'
import { campaignOwned } from '../campaigns/links'
export function drafts(db: DatabaseSync, brand: string, key?: string) {
  return db
    .prepare(
      `SELECT r.id,r.title,r.body,r.updated,r.revision,r.attachments,r.reminder,d.source,d.account FROM documents d JOIN revisions r ON r.brand=d.brand AND r.id=d.id WHERE d.brand=? AND (? IS NULL OR d.id=?) AND r.revision=(SELECT max(revision) FROM revisions WHERE id=d.id AND brand=d.brand) ORDER BY r.updated DESC,r.rowid DESC`
    )
    .all(brand, key ?? null, key ?? null)
    .map((r) => ({ ...r, attachments: JSON.parse(String(r.attachments)) }) as Draft)
}
export function current(db: DatabaseSync, brand: string, key: string, revision?: number) {
  const doc = drafts(db, brand, key)[0]
  requireThat(doc, 'forbidden')
  requireThat(revision === undefined || doc.revision === revision, 'stale')
  return doc
}
export const studio = {
  'brief.read': operation(z.strictObject({ ...scope, id }), ({ db }, { brand, id }) =>
    current(db, brand, id)
  ),
  'brief.save': operation(
    z.strictObject({
      ...scope,
      id,
      revision: z.number().int().nonnegative(),
      title: z.string().max(240),
      body: z.string().max(250000),
      source: id.nullable(),
      account: id.nullable(),
      attachments: z.array(id).max(12),
      reminder: z.number().int().min(1).max(8640000000000000).nullable()
    }),
    (ctx, a) => {
      const { db } = ctx
      const result = transaction(db, () => {
        const { brand, id, source, account, revision } = a
        requireThat(!campaignOwned(db, brand, id), 'forbidden')
        if (revision === 0) {
          requireThat(!db.prepare('SELECT 1 FROM documents WHERE id=?').get(id), 'stale')
          requireThat(!!source === !!account)
          if (source && account) {
            requireThat(!current(db, brand, source).source)
            requireThat(
              db.prepare('SELECT 1 FROM accounts WHERE id=? AND brand=?').get(account, brand),
              'forbidden'
            )
            requireThat(
              !db
                .prepare('SELECT 1 FROM documents WHERE brand=? AND source=? AND account=?')
                .get(brand, source, account),
              'duplicate'
            )
          }
          db.prepare('INSERT INTO documents VALUES(?,?,?,?)').run(id, brand, source, account)
        } else {
          const old = current(db, brand, id, revision)
          requireThat(old.source === source && old.account === account, 'forbidden')
        }
        requireThat(new Set(a.attachments).size === a.attachments.length)
        for (const asset of a.attachments)
          requireThat(
            db.prepare('SELECT 1 FROM assets WHERE brand=? AND id=?').get(brand, asset),
            'forbidden'
          )
        db.prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?,?)').run(
          brand,
          id,
          revision + 1,
          a.title,
          a.body,
          Date.now(),
          JSON.stringify(a.attachments),
          a.reminder
        )
        return current(db, brand, id)
      })
      ctx.changed()
      return result
    }
  ),
  'brief.history': operation(
    z.strictObject({ ...scope, id }),
    ({ db }, { brand, id }) =>
      db
        .prepare(
          'SELECT revision,title,body,updated FROM revisions WHERE brand=? AND id=? ORDER BY revision DESC LIMIT 25'
        )
        .all(brand, id) as Pick<Draft, 'revision' | 'title' | 'body' | 'updated'>[]
  )
}
