import { portable } from './portable'
import { services } from '../setup/service'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { id, operation, scope, type Context } from '../../main/runtime/core/operation'
import { setPref, pref, requireThat, transaction } from '../../main/runtime/core/storage'
import { drafts } from '../studio'
import { accountKey } from './accountIdentity'
import { centerPreset, validCenterUrl } from '../../shared/accountCenter'
import type { Account, AutomationBinding, Snapshot } from '../../shared/types'
function readBinding(db: Context['db'], brand: string): AutomationBinding | null {
  if (!brand) return null
  const raw = pref(db, 'automation_binding:' + brand)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<AutomationBinding>
    if (typeof parsed.engine === 'string' && typeof parsed.instance === 'string') {
      return {
        engine: parsed.engine,
        instance: parsed.instance,
        status: parsed.status === 'verified' || parsed.status === 'error' ? parsed.status : 'bound',
        verifiedAt: typeof parsed.verifiedAt === 'number' ? parsed.verifiedAt : null
      }
    }
  } catch {
    return null
  }
  return null
}
export function listAccounts(db: Context['db'], active: string) {
  return db
    .prepare(
      `SELECT a.id,a.platform,a.label,a.handle,p.url centerUrl,w.accountId workId,w.appId application,coalesce(w.instance,b.instance) instance,w.local remark,w.pending,b.instance browserInstance,coalesce(s.status,'unchecked') sessionStatus,s.verified_at verifiedAt
         FROM accounts a
         LEFT JOIN account_pages p ON p.id=a.id AND p.brand=a.brand
         LEFT JOIN work_links w ON w.id=a.id AND w.brand=a.brand
         LEFT JOIN browser_bindings b ON b.id=a.id AND b.brand=a.brand
         LEFT JOIN account_sessions s ON s.id=a.id AND s.brand=a.brand
           AND s.instance=coalesce(w.instance,b.instance) AND s.work_id=coalesce(w.accountId,'')
         WHERE a.brand=? ORDER BY a.rowid`
    )
    .all(active) as Account[]
}
function snapshot({ db, active, locale }: Context): Snapshot {
  return {
    active,
    locale,
    trayMode: pref(db, 'tray_mode') === '1',
    automationBinding: readBinding(db, active),
    brands: db.prepare('SELECT id,name FROM brands ORDER BY rowid').all(),
    drafts: drafts(db, active),
    accounts: listAccounts(db, active),
    media: db
      .prepare('SELECT id,name,mime,length(bytes) size FROM assets WHERE brand=? ORDER BY rowid DESC')
      .all(active),
    agentServices: services(db, active),
    profiles: db
      .prepare('SELECT id,provider,region,model,baseUrl,protocol,revision FROM profiles WHERE brand=?')
      .all(active)
  } as unknown as Snapshot
}
const label = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}]+$/u)
const accountFields = {
  ...scope,
  platform: z.string(),
  label,
  handle: z.string().trim().min(1).max(120).optional(),
  centerUrl: z.string().trim().max(1024).optional()
}
function saveCenter(c: Context, brand: string, id: string, platform: string, value?: string) {
  if (value === undefined) return
  requireThat(validCenterUrl(platform, value))
  if (!value || value === centerPreset(platform)) {
    c.db.prepare('DELETE FROM account_pages WHERE brand=? AND id=?').run(brand, id)
  } else {
    c.db
      .prepare(
        'INSERT INTO account_pages(brand,id,url) VALUES(?,?,?) ON CONFLICT(brand,id) DO UPDATE SET url=excluded.url'
      )
      .run(brand, id, value)
  }
}
export const workspaces = {
  ...portable,
  'workspace.list': operation(z.strictObject({}), snapshot),
  'workspace.create': operation(z.strictObject({ name: label }), (c, { name }) => {
    const key = randomUUID()
    transaction(c.db, () => {
      requireThat(
        c.db.prepare('INSERT OR IGNORE INTO brands VALUES(?,?)').run(key, name).changes,
        'duplicate'
      )
      setPref(c.db, 'active', key)
    })
    c.active = key
    c.changed()
    return snapshot(c)
  }),
  'workspace.select': operation(z.strictObject({ id }), (c, { id }) => {
    requireThat(c.db.prepare('SELECT id FROM brands WHERE id=?').get(id), 'forbidden')
    setPref(c.db, 'active', id)
    c.active = id
    return snapshot(c)
  }),
  'workspace.language': operation(
    z.strictObject({ locale: z.enum(['en', 'zh-CN']) }),
    (c, { locale }) => {
      setPref(c.db, 'locale', locale)
      c.locale = locale
      return locale
    }
  ),
  'workspace.tray': operation(z.strictObject({ enabled: z.boolean() }), (c, { enabled }) => {
    setPref(c.db, 'tray_mode', enabled ? '1' : '0')
    c.changed()
    return enabled
  }),
  'account.bindBrowser': operation(
    z.strictObject({ ...scope, id, instance: z.string().min(1).max(180).nullable() }),
    (c, a) => {
      requireThat(c.active === a.brand, 'forbidden')
      requireThat(
        c.db.prepare('SELECT 1 FROM accounts WHERE brand=? AND id=?').get(a.brand, a.id),
        'forbidden'
      )
      requireThat(
        !c.db
          .prepare(
            "SELECT 1 FROM deliveries WHERE brand=? AND account=? AND state IN ('preparing','uncertain')"
          )
          .get(a.brand, a.id),
        'denied'
      )
      transaction(c.db, () => {
        c.db.prepare('DELETE FROM account_sessions WHERE brand=? AND id=?').run(a.brand, a.id)
        if (a.instance)
          c.db
            .prepare(
              `INSERT INTO browser_bindings(brand,id,instance,session_status,verified_at) VALUES(?,?,?,'unchecked',NULL)
               ON CONFLICT(brand,id) DO UPDATE SET instance=excluded.instance,session_status='unchecked',verified_at=NULL`
            )
            .run(a.brand, a.id, a.instance)
        else c.db.prepare('DELETE FROM browser_bindings WHERE brand=? AND id=?').run(a.brand, a.id)
      })
      c.changed()
      return true
    }
  ),
  'account.update': operation(
    z.strictObject({
      ...accountFields,
      id,
      before: z.strictObject({
        label: z.string(),
        handle: z.string(),
        centerUrl: z.string().nullable().optional()
      })
    }),
    (c, a) => {
      requireThat(c.active === a.brand, 'forbidden')
      transaction(c.db, () => {
        const old = c.db
          .prepare(
            'SELECT a.platform,a.label,a.handle,p.url centerUrl,w.pending FROM accounts a LEFT JOIN account_pages p ON p.id=a.id AND p.brand=a.brand LEFT JOIN work_links w ON w.brand=a.brand AND w.id=a.id WHERE a.brand=? AND a.id=?'
          )
          .get(a.brand, a.id)
        requireThat(old && old.platform === a.platform, 'forbidden')
        requireThat(old.label === a.before.label && old.handle === a.before.handle, 'stale')
        if (a.centerUrl !== undefined)
          requireThat((a.before.centerUrl ?? null) === old.centerUrl, 'stale')
        const handle = a.handle ?? a.before.handle
        const canonical = accountKey(a.platform, a.label, handle)
        requireThat(
          !old.pending &&
            !c.db.prepare('SELECT 1 FROM work_creations WHERE brand=? AND id=?').get(a.brand, a.id),
          'denied'
        )
        requireThat(
          !c.db
            .prepare(
              "SELECT 1 FROM deliveries WHERE brand=? AND account=? AND state IN ('preparing','uncertain','scheduled')"
            )
            .get(a.brand, a.id),
          'denied'
        )
        // A page preference is independent of the signed-in identity.
        if (old.label !== a.label || old.handle !== handle)
          requireThat(
            c.db
              .prepare(
                'UPDATE OR IGNORE accounts SET label=?,handle=?,canonical=? WHERE brand=? AND id=?'
              )
              .run(a.label, handle, canonical, a.brand, a.id).changes,
            'duplicate'
          )
        saveCenter(c, a.brand, a.id, a.platform, a.centerUrl)
      })
      c.changed()
      return a.id
    }
  ),
  'account.add': operation(z.strictObject(accountFields), (c, a) => {
    requireThat(c.active === a.brand, 'forbidden')
    const key = randomUUID()
    const canonical = accountKey(a.platform, a.label, a.handle)
    const handle = a.handle ?? ''
    transaction(c.db, () => {
      requireThat(
        c.db
          .prepare('INSERT OR IGNORE INTO accounts VALUES(?,?,?,?,?,?)')
          .run(key, a.brand, a.platform, a.label, handle, canonical).changes,
        'duplicate'
      )
      saveCenter(c, a.brand, key, a.platform, a.centerUrl)
    })
    c.changed()
    return { id: key, platform: a.platform, label: a.label, handle }
  })
}
