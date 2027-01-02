import { accountKey } from '../workspaces/accountIdentity'
import { workPlatform } from '../../shared/catalog'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { operation, id, scope, type Context } from '../../main/runtime/core/operation'
import { requireThat, Issue, transaction } from '../../main/runtime/core/storage'
const ref = z.string().min(1).max(180)
const appNameRef = z.string().min(1).max(200)
const account = z.object({
  accountId: ref,
  appId: ref,
  appName: appNameRef,
  accountName: z.string().max(320),
  enabled: z.boolean(),
  allowedActions: z.array(z.string())
})
const remark = z.string().max(2000)
const detail = z.object({ account, remark: remark.default('') })
const target = { ...scope, id, instance: ref, accountId: ref, appId: ref }
type Target = { brand: string; id: string; instance: string; accountId: string; appId: string }
type Pair = Target & {
  baseName: string | null
  requestedName: string | null
  token: string | null
  local: string
  base: string
  pending: string | null
  requested: string | null
}
function check(c: Context, a: Target) {
  requireThat(c.active === a.brand, 'forbidden')
  requireThat(
    c.db.prepare('SELECT 1 FROM accounts WHERE brand=? AND id=?').get(a.brand, a.id),
    'forbidden'
  )
  const mapping = c.db.prepare('SELECT * FROM work_links WHERE brand=? AND id=?').get(a.brand, a.id) as
    Pair | undefined
  if (mapping)
    requireThat(
      mapping.instance === a.instance && mapping.appId === a.appId && mapping.accountId === a.accountId,
      'forbidden'
    )
  return mapping
}
async function getRemote(c: Context, a: Target) {
  const result = detail.safeParse(
    await c.ports.work(c.signal, a.instance, 'get', { accountId: a.accountId })
  )
  requireThat(result.success, 'connection')
  const r = result.data
  const platform = workPlatform(r.account.appName)
  requireThat(
    platform &&
      c.db
        .prepare('SELECT 1 FROM accounts WHERE brand=? AND id=? AND platform=?')
        .get(a.brand, a.id, platform.id),
    'denied'
  )
  requireThat(
    r.account.enabled &&
      r.account.allowedActions.includes('get') &&
      r.account.accountId === a.accountId &&
      r.account.appId === a.appId,
    'denied'
  )
  return r
}
const label = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}]+$/u)
const local = { ...scope, id }
function owner(c: Context, a: { brand: string; id: string }) {
  const item = c.db
    .prepare('SELECT label,platform,handle FROM accounts WHERE brand=? AND id=?')
    .get(a.brand, a.id)
  requireThat(item && a.brand === c.active, 'forbidden')
  return { label: String(item.label), platform: String(item.platform), handle: String(item.handle) }
}
async function applications(c: Context, instance: string, appId?: string, query?: string) {
  const raw = await c.ports.work(c.signal, instance, 'options.get', {
    ...(appId ? { appId } : {}),
    ...(query ? { query } : {}),
    limit: 50
  })
  const v = z
    .object({
      apps: z.array(z.object({ appId: ref, appName: appNameRef, canCreate: z.boolean() })).default([]),
      blockedReasons: z.array(z.unknown()).default([]),
      configuration: z
        .object({
          blockedReasons: z.array(z.unknown()).default([])
        })
        .optional()
    })
    .safeParse(raw)
  requireThat(v.success, 'connection')
  return {
    apps: v.data.apps,
    blockedReasons: [...v.data.blockedReasons, ...(v.data.configuration?.blockedReasons ?? [])]
  }
}
const preview = z.strictObject(target)
async function importOne(
  c: Context,
  a: {
    brand: string
    instance: string
    appId: string
    accountId: string
    accountName: string
    handle?: string
  }
) {
  const parsed = detail.safeParse(
    await c.ports.work(c.signal, a.instance, 'get', { accountId: a.accountId })
  )
  requireThat(parsed.success, 'connection')
  const r = parsed.data
  const p = workPlatform(r.account.appName)
  requireThat(
    c.active === a.brand &&
      p &&
      r.account.allowedActions.includes('get') &&
      r.account.enabled &&
      r.account.accountId === a.accountId &&
      r.account.appId === a.appId &&
      r.account.accountName === a.accountName,
    'denied'
  )
  requireThat(label.safeParse(a.accountName).success)
  const canonical = accountKey(p.id, a.accountName, a.handle)
  const id = randomUUID()
  transaction(c.db, () => {
    requireThat(
      c.db
        .prepare('INSERT OR IGNORE INTO accounts VALUES(?,?,?,?,?,?)')
        .run(id, a.brand, p.id, a.accountName, a.handle ?? '', canonical).changes,
      'duplicate'
    )
    requireThat(
      c.db
        .prepare(
          'INSERT OR IGNORE INTO work_links (brand,id,instance,accountId,appId,local,base,baseName,token) VALUES(?,?,?,?,?,?,?,?,?)'
        )
        .run(
          a.brand,
          id,
          a.instance,
          a.accountId,
          a.appId,
          r.remark,
          r.remark,
          a.accountName,
          randomUUID()
        ).changes,
      'duplicate'
    )
  })
  return id
}
export const work = {
  'work.import': operation(
    z.strictObject({
      ...scope,
      instance: ref,
      appId: ref,
      accountId: ref,
      accountName: ref,
      handle: z.string().trim().min(1).max(120).optional()
    }),
    async (c, a) => {
      const id = await importOne(c, a)
      c.changed()
      return id
    }
  ),
  'work.importBatch': operation(
    z.strictObject({
      ...scope,
      instance: ref,
      items: z
        .array(
          z.strictObject({
            appId: ref,
            accountId: ref,
            accountName: ref,
            handle: z.string().trim().min(1).max(120).optional()
          })
        )
        .min(1)
        .max(50)
    }),
    async (c, a) => {
      requireThat(c.active === a.brand, 'forbidden')
      const results: Array<{
        accountId: string
        status: 'imported' | 'duplicate' | 'failed'
        id?: string
        reason?: string
      }> = []
      let imported = 0,
        duplicates = 0,
        failed = 0
      for (const item of a.items) {
        c.signal.throwIfAborted()
        try {
          const id = await importOne(c, { brand: a.brand, instance: a.instance, ...item })
          imported++
          results.push({ accountId: item.accountId, status: 'imported', id })
        } catch (e) {
          const code = e instanceof Issue ? e.code : 'unexpected'
          if (code === 'duplicate') {
            duplicates++
            results.push({ accountId: item.accountId, status: 'duplicate', reason: code })
          } else {
            failed++
            results.push({ accountId: item.accountId, status: 'failed', reason: code })
          }
        }
      }
      if (imported > 0) c.changed()
      return { imported, duplicates, failed, results }
    }
  ),
  'work.unlink': operation(z.strictObject({ ...local, accountId: ref }), (c, a) => {
    requireThat(
      !c.db
        .prepare("SELECT 1 FROM deliveries WHERE account=? AND state IN ('preparing','uncertain')")
        .get(a.id),
      'denied'
    )
    requireThat(
      c.db
        .prepare('DELETE FROM work_links WHERE brand=? AND id=? AND accountId=? AND pending IS NULL')
        .run(a.brand, a.id, a.accountId).changes,
      'denied'
    )
    c.changed()
    return true
  }),
  'work.apps': operation(z.strictObject({ ...local, instance: ref }), async (c, a) => {
    const item = owner(c, a)
    const { apps } = await applications(c, a.instance, undefined, item.platform)
    return apps.filter((x) => workPlatform(x.appName)?.id === item.platform && x.canCreate)
  }),
  'work.create': operation(
    z.strictObject({ ...local, instance: ref, appId: ref, remark }),
    async (c, a) => {
      const item = owner(c, a)
      requireThat(!c.db.prepare('SELECT 1 FROM work_links WHERE id=?').get(a.id), 'duplicate')
      const prior = c.db.prepare('SELECT * FROM work_creations WHERE id=?').get(a.id)
      const key = randomUUID()
      let raw
      if (prior) {
        requireThat(
          prior.operation && prior.instance === a.instance && prior.appId === a.appId,
          'unexpected'
        )
        raw = await c.ports.work(c.signal, a.instance, 'operations.get', {
          operationId: prior.operation
        })
      } else {
        const options = await applications(c, a.instance, undefined, item.platform)
        requireThat(
          options.apps.some(
            (x) => x.appId === a.appId && x.canCreate && workPlatform(x.appName)?.id === item.platform
          ),
          'denied'
        )
        const selected = await applications(c, a.instance, a.appId)
        requireThat(!selected.blockedReasons.length && a.brand === c.active, 'denied')
        requireThat(await c.ports.confirmWork(item.label + '\n' + a.remark, item.platform), 'canceled')
        c.signal.throwIfAborted()
        requireThat(
          !c.db.prepare('SELECT 1 FROM work_links WHERE id=?').get(a.id) && c.active === a.brand,
          'stale'
        )
        requireThat(
          c.db
            .prepare('INSERT OR IGNORE INTO work_creations VALUES(?,?,?,?,?,NULL)')
            .run(a.brand, a.id, a.instance, a.appId, key).changes,
          'duplicate'
        )
        raw = await c.ports.work(
          c.signal,
          a.instance,
          'create',
          { appId: a.appId, account: item.label, remark: a.remark, reviewConfiguration: true },
          key
        )
      }
      const r = z
        .object({
          status: z.string(),
          accountId: z.string().optional(),
          operationId: z.string().optional()
        })
        .parse(raw)
      if (r.operationId)
        c.db.prepare('UPDATE work_creations SET operation=? WHERE id=?').run(r.operationId, a.id)
      if (['not-dispatched', 'cancelled'].includes(r.status)) {
        c.db.prepare('DELETE FROM work_creations WHERE id=?').run(a.id)
        throw new Issue('canceled')
      }
      if (r.status !== 'succeeded' || !r.accountId) return false
      const target = { ...a, accountId: r.accountId }
      const remote = await getRemote(c, target)
      requireThat(remote.account.accountName === item.label, 'stale')
      transaction(c.db, () => {
        requireThat(
          c.db
            .prepare(
              'INSERT OR IGNORE INTO work_links(brand,id,instance,appId,accountId,local,base,baseName,token) VALUES(?,?,?,?,?,?,?,?,?)'
            )
            .run(
              a.brand,
              a.id,
              a.instance,
              a.appId,
              target.accountId,
              remote.remark,
              remote.remark,
              item.label,
              key
            ).changes,
          'duplicate'
        )
        c.db.prepare('DELETE FROM work_creations WHERE id=?').run(a.id)
      })
      c.changed()
      return true
    }
  ),
  'work.list': operation(
    z.strictObject({
      ...scope,
      instance: ref,
      page: z.number().int().min(1).max(1000),
      query: z.string().trim().max(200).optional(),
      socialOnly: z.boolean().optional()
    }),
    async (c, a) => {
      const schema = z.object({ records: z.array(account).max(100), total: z.number().int() })
      const fetchPage = async (page: number) => {
        const raw = await c.ports.work(c.signal, a.instance, 'list', {
          page,
          pageSize: 50,
          ...(a.query ? { query: a.query } : {})
        })
        const parsed = schema.safeParse(raw)
        requireThat(parsed.success, 'connection')
        return parsed.data
      }
      if (!a.socialOnly) {
        const data = await fetchPage(a.page)
        requireThat(c.active === a.brand, 'forbidden')
        return { ...data, totalAll: data.total }
      }
      const matched: z.infer<typeof account>[] = []
      let totalAll = 0
      for (let page = 1; page <= 10; page++) {
        c.signal.throwIfAborted()
        const data = await fetchPage(page)
        totalAll = data.total
        for (const r of data.records) {
          if (workPlatform(r.appName)) matched.push(r)
        }
        if (!data.records.length || page * 50 >= data.total) break
      }
      requireThat(c.active === a.brand, 'forbidden')
      return { records: matched, total: matched.length, totalAll }
    }
  ),
  'work.preview': operation(preview, async (c, a) => {
    check(c, a)
    const remote = await getRemote(c, a)
    let pair = check(c, a)
    if (
      pair?.pending &&
      remote.remark === pair.requested &&
      (!pair.requestedName || pair.requestedName === remote.account.accountName)
    ) {
      c.db
        .prepare(
          'UPDATE work_links SET base=?,local=?,baseName=coalesce(requestedName,baseName),requestedName=NULL,requested=NULL,pending=NULL WHERE id=? AND pending=?'
        )
        .run(remote.remark, remote.remark, a.id, pair.pending)
      pair = check(c, a)
    }
    return {
      remote,
      baseName: pair?.baseName ?? null,
      token: pair?.token ?? null,
      local: pair?.local ?? '',
      base: pair?.base ?? null,
      pending: !!pair?.pending
    }
  }),
  'work.apply': operation(
    z.strictObject({
      ...target,
      local: remark,
      name: label.optional(),
      token: ref.nullable().optional(),
      remote: remark,
      accountName: z.string().max(320),
      direction: z.enum(['pull', 'push', 'local'])
    }),
    async (c, a) => {
      const previous = check(c, a)
      requireThat(
        !c.db
          .prepare("SELECT 1 FROM deliveries WHERE account=? AND state IN ('preparing','uncertain')")
          .get(a.id),
        'denied'
      )
      requireThat(!previous?.pending, 'unexpected')
      const name = a.direction === 'pull' ? a.accountName : (a.name ?? owner(c, a).label)
      requireThat(label.safeParse(name).success)
      requireThat(a.token === undefined || a.token === (previous?.token ?? null), 'stale')
      if (a.direction === 'push')
        requireThat(await c.ports.confirmWork(name + '\n' + a.local, owner(c, a).platform), 'canceled')
      const r = await getRemote(c, a)
      requireThat(r.account.accountName === a.accountName && r.remark === a.remote, 'stale')
      const pair = check(c, a)
      requireThat(
        !pair?.pending &&
          pair?.token === previous?.token &&
          pair?.base === previous?.base &&
          pair?.local === previous?.local,
        'stale'
      )
      const push = a.direction === 'push'
      if (push)
        requireThat(
          r.account.allowedActions.includes('update') &&
            (a.local !== a.remote || name !== a.accountName),
          'denied'
        )
      const action = push ? randomUUID() : null
      const save = c.db.prepare(
        `INSERT OR IGNORE INTO work_links(brand,id,instance,accountId,appId,local,base,pending,requested) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(brand,id) DO UPDATE SET local=excluded.local,base=excluded.base,pending=excluded.pending,requested=excluded.requested`
      )
      transaction(c.db, () => {
        requireThat(
          save.run(
            a.brand,
            a.id,
            a.instance,
            a.accountId,
            a.appId,
            a.direction === 'pull' ? a.remote : a.local,
            a.direction === 'local' && previous ? previous.base : a.remote,
            action,
            push ? a.local : null
          ).changes,
          'duplicate'
        )
        c.db
          .prepare('UPDATE work_links SET token=?,requestedName=?,baseName=? WHERE id=?')
          .run(
            randomUUID(),
            push ? name : null,
            a.direction === 'local' ? (previous?.baseName ?? a.accountName) : a.accountName,
            a.id
          )
        const existing = owner(c, a)
        requireThat(
          c.db
            .prepare('UPDATE OR IGNORE accounts SET label=?,canonical=? WHERE id=? AND brand=?')
            .run(name, accountKey(existing.platform, name, existing.handle), a.id, a.brand).changes,
          'duplicate'
        )
        c.db.prepare('DELETE FROM work_creations WHERE id=?').run(a.id)
      })
      if (push && action) {
        try {
          const saved = await c.ports.work(
            c.signal,
            a.instance,
            'update',
            {
              accountId: a.accountId,
              patch: {
                ...(name !== a.accountName ? { account: name } : {}),
                ...(a.local !== a.remote ? { remark: a.local } : {})
              }
            },
            action
          )
          requireThat(z.object({ saved: z.literal(true) }).safeParse(saved).success)
          const confirmed = await getRemote(c, a)
          requireThat(confirmed.remark === a.local && confirmed.account.accountName === name)
          requireThat(
            c.db
              .prepare(
                'UPDATE work_links SET base=?,baseName=requestedName,requestedName=NULL,pending=NULL,requested=NULL WHERE id=? AND pending=?'
              )
              .run(a.local, a.id, action).changes
          )
        } catch {
          throw new Issue('unexpected')
        }
      }
      c.changed()
      return true
    }
  )
}
