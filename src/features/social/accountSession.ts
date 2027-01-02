import { z } from 'zod'
import type { Context } from '../../main/runtime/core/operation'
import { requireThat, transaction } from '../../main/runtime/core/storage'
import { platforms } from '../../shared/catalog'
import type { Account, BrowserStatus, SessionStatus } from '../../shared/types'
import { listAccounts } from '../workspaces'

const sessions = z.object({
  sessions: z.array(
    z.object({
      session: z.object({ kind: z.string(), accountId: z.string().optional() }),
      sites: z.array(
        z.object({
          site: z.string(),
          state: z.string(),
          accountLabel: z.string().optional(),
          observedAccountLabel: z.string().optional(),
          observedAt: z.string().optional(),
          accountSwitchedAt: z.string().optional()
        })
      )
    })
  )
})
const normalize = (v: string) => v.normalize('NFKC').trim().replace(/^@/, '').toLowerCase()
const homes = new Map(platforms.map((p) => [p.id, new URL(p.home)]))

export function statusFor(raw: unknown, account: Account, peers: Account[]): SessionStatus {
  const parsed = sessions.safeParse(raw)
  const locals = peers.filter((p) => !p.workId)
  if (!parsed.success) {
    // Older connectors supplied just a site-wide flag, with no managed account identity.
    const legacy = z.object({ status: z.string(), sessions: z.never().optional() }).safeParse(raw)
    if (!account.workId && legacy.success && locals.length === 1) {
      if (legacy.data.status === 'signed-in') return 'signed-in'
      if (['signed-out', 'sign-in-required'].includes(legacy.data.status)) return 'signed-out'
    }
    return 'unchecked'
  }
  const entry = parsed.data.sessions.find(({ session }) =>
    account.workId
      ? session.kind === 'account' && session.accountId === account.workId
      : session.kind === 'default'
  )
  const host = homes.get(account.platform)?.hostname
  const evidence = entry?.sites.find(({ site }) => {
    const domain = site.toLowerCase()
    return host === domain || (domain.includes('.') && host?.endsWith('.' + domain))
  })
  if (evidence?.state === 'sign-in-required') return 'signed-out'
  if (evidence?.state !== 'signed-in') return 'unchecked'
  if (account.workId) return 'signed-in'

  // A default session is shared. Never credit the same sign-in to every local row.
  const switched = Date.parse(evidence.accountSwitchedAt || '') || 0
  const observed = Date.parse(evidence.observedAt || '') || 0
  const label = normalize(
    (switched > observed ? undefined : evidence.observedAccountLabel) || evidence.accountLabel || ''
  )
  if (!label) return 'browser-signed-in'
  const matches = locals.filter((p) => normalize(p.handle) === label || normalize(p.label) === label)
  if (matches.length !== 1) return 'browser-signed-in'
  return matches[0].id === account.id ? 'signed-in' : 'mismatch'
}

type Check = { status: SessionStatus; verifiedAt: number }
export async function refreshSessions(
  c: Context,
  brand: string,
  options: { id?: string; instance?: string; browser?: BrowserStatus } = {}
) {
  // A slower background refresh must not overwrite a later check after sign-in.
  const verifiedAt = Date.now()
  const bound = listAccounts(c.db, brand).filter((a) => a.instance && !a.pending)
  const target = options.id ? bound.find((a) => a.id === options.id) : undefined
  if (options.id) requireThat(target, 'denied')
  const groups = new Map<string, Map<string, Account[]>>()
  for (const row of bound) {
    if (options.instance && row.instance !== options.instance) continue
    if (target && (row.instance !== target.instance || row.platform !== target.platform)) continue
    const sites = groups.get(row.instance!) ?? new Map<string, Account[]>()
    const peers = sites.get(row.platform) ?? []
    peers.push(row)
    sites.set(row.platform, peers)
    groups.set(row.instance!, sites)
  }
  const checks = new Map<string, Check>()
  if (!groups.size) return checks
  const browser = options.browser ?? (await c.ports.detect(c.signal))
  requireThat(browser.status !== 'browser-incompatible', 'browser-incompatible')
  for (const [instance, sites] of groups) {
    c.signal.throwIfAborted()
    requireThat(c.active === brand, 'forbidden')
    const online = browser.instances.some((i) => i.id === instance)
    const evidence = new Map<string, unknown>()
    if (online) {
      await c.ports
        .session(c.signal, instance, async (run) => {
          for (const platform of sites.keys()) {
            const site = homes.get(platform)?.origin
            if (!site) continue
            c.signal.throwIfAborted()
            requireThat(c.active === brand, 'forbidden')
            const raw = await run('browser.sessions.list', { site }).catch(() => null)
            evidence.set(platform, raw)
          }
        })
        .catch(() => {})
    }
    c.signal.throwIfAborted()
    requireThat(c.active === brand, 'forbidden')
    transaction(c.db, () => {
      const current = new Map(listAccounts(c.db, brand).map((a) => [a.id, a]))
      const save = c.db
        .prepare(`INSERT INTO account_sessions(brand,id,instance,work_id,status,verified_at)
        VALUES(?,?,?,?,?,?) ON CONFLICT(brand,id) DO UPDATE SET instance=excluded.instance,
        work_id=excluded.work_id,status=excluded.status,verified_at=excluded.verified_at`)
      for (const [platform, peers] of sites) {
        for (const row of peers) {
          const fresh = current.get(row.id)
          if (
            !fresh ||
            fresh.pending ||
            fresh.instance !== instance ||
            fresh.workId !== row.workId ||
            fresh.label !== row.label ||
            fresh.handle !== row.handle ||
            (fresh.verifiedAt ?? 0) > verifiedAt
          )
            continue
          const status = online ? statusFor(evidence.get(platform), row, peers) : 'offline'
          save.run(brand, row.id, instance, row.workId ?? '', status, verifiedAt)
          checks.set(row.id, { status, verifiedAt })
        }
      }
    })
  }
  if (checks.size) c.changed()
  return checks
}
