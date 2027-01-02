import { setTimeout as pause } from 'node:timers/promises'
import { startOpenPreview, type ReportOpen } from './openPreview'
import { findReusablePage, recordPageLoaded, sameOriginAndPath } from './pageReuse'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Context } from '../../main/runtime/core/operation'
import { requireThat } from '../../main/runtime/core/storage'
import { platforms, workPlatform } from '../../shared/catalog'
import { launchHeld } from '../../shared/types'
import type { Link } from './index'

export async function checkWorkAccess(c: Context, l: Link) {
  if (l.bindingKind !== 'local') {
    const raw = await c.ports.work(c.signal, l.instance, 'get', { accountId: l.accountId })
    const check = z
      .object({
        account: z.object({
          accountId: z.literal(l.accountId),
          appId: z.literal(l.appId),
          appName: z.string(),
          enabled: z.literal(true),
          allowedActions: z.array(z.string()),
          accountName: z.string()
        })
      })
      .safeParse(raw)
    requireThat(
      check.success &&
        check.data.account.accountName === l.baseName &&
        workPlatform(check.data.account.appName)?.id === l.platform &&
        check.data.account.allowedActions.includes('open'),
      'denied'
    )
  }
}

const receipt = z.object({
  status: z.string(),
  accountId: z.string().optional(),
  pageContextId: z.string().optional(),
  operationId: z.string().optional(),
  autofill: z.object({ status: z.string(), reason: z.string().optional() }).optional()
})

async function openManaged(
  c: Context,
  l: Link,
  recheck: () => void,
  report: ReportOpen | undefined,
  verify: () => Promise<void>
) {
  report?.({ stage: 'open' })
  const result = receipt.safeParse(
    await c.ports.work(c.signal, l.instance, 'open', { accountId: l.accountId }, randomUUID())
  )
  requireThat(result.success, 'connection')
  let record = result.data
  const operationId = record.operationId
  let preview: ReturnType<typeof startOpenPreview> | undefined
  let polled = false
  try {
    while (true) {
      recheck()
      requireThat(
        record.status !== 'denied' && (!record.accountId || record.accountId === l.accountId),
        'denied'
      )
      if (record.status === 'open-limit') return 'limit' as const
      const running =
        record.status === 'running' ||
        (record.status === 'succeeded' && record.autofill?.status === 'running')
      const uncertain = record.status === 'outcome-unknown'
      if (
        report &&
        record.accountId === l.accountId &&
        record.pageContextId &&
        (running || record.status === 'succeeded')
      ) {
        if (preview && preview.pageContextId !== record.pageContextId) {
          await preview.stop()
          preview = undefined
          recheck()
        }
        preview ??= startOpenPreview(c, l, recheck, report, record.pageContextId, verify)
      }
      // Follow only the original operation. An unknown outcome is never replayed.
      if (!operationId || (!running && !uncertain) || (polled && (!report || uncertain))) break
      if (!polled) report?.({ stage: 'confirm' })
      else await pause(750, undefined, { signal: c.signal })
      polled = true
      recheck()
      const next = receipt.safeParse(
        await c.ports.work(c.signal, l.instance, 'operations.get', { operationId })
      )
      requireThat(next.success, 'connection')
      if (next.data.status === 'record-unavailable') {
        if (record.status === 'succeeded' && record.accountId === l.accountId && record.pageContextId) {
          break
        }
        return 'unconfirmed' as const
      }
      requireThat(next.data.operationId === operationId, 'connection')
      record = {
        ...record,
        ...next.data,
        accountId: next.data.accountId ?? record.accountId,
        pageContextId: next.data.pageContextId ?? record.pageContextId,
        autofill: next.data.autofill ?? record.autofill
      }
    }
    if (record.status === 'succeeded' && record.accountId === l.accountId && record.pageContextId)
      await preview?.finish()
  } finally {
    await preview?.stop()
  }
  if (record.status === 'waiting-user') return 'review' as const
  if (record.status !== 'succeeded' || !record.pageContextId || record.accountId !== l.accountId)
    return 'unconfirmed' as const
  if (record.autofill?.status === 'running') return 'signing-in' as const
  if (
    record.autofill?.reason === 'extra-fields-required' ||
    record.autofill?.reason === 'extra-fields-changed'
  )
    return 'account-details' as const
  if (
    record.autofill?.status === 'failed' ||
    (record.autofill?.status === 'skipped' && record.autofill.reason !== 'already-signed-in')
  )
    return 'sign-in' as const
  return 'managed' as const
}

export async function openAccount(
  c: Context,
  l: Link,
  recheck: () => void,
  centerUrl: string | undefined,
  report: ReportOpen | undefined,
  verify: () => Promise<void>
) {
  report?.({ stage: 'detect' })
  let browser = await c.ports.detect(c.signal)
  requireThat(browser.status !== 'browser-incompatible', 'browser-incompatible')
  if (
    !browser.instances.length &&
    browser.installation === 'detected' &&
    !launchHeld(browser) &&
    c.ports.launchBrowser
  ) {
    recheck()
    report?.({ stage: 'launch' })
    browser = await c.ports.launchBrowser(c.signal)
  }
  if (!browser.instances.some((i) => i.id === l.instance)) return 'offline' as const
  recheck()
  if (l.bindingKind === 'work') {
    report?.({ stage: 'access' })
    await checkWorkAccess(c, l)
    recheck()
    if (!centerUrl) return openManaged(c, l, recheck, report, verify)
  }

  const home = centerUrl || platforms.find((p) => p.id === l.platform)?.home
  requireThat(home && new URL(home).protocol === 'https:', 'unsupported')
  return c.ports.session(c.signal, l.instance, async (run) => {
    recheck()
    report?.({ stage: 'open' })
    const existing = await findReusablePage(run, {
      accountId: l.accountId || undefined,
      matchUrl: (u) => sameOriginAndPath(u, home)
    })
    if (existing) {
      await run('page.focus', { pageContextId: existing.pageContextId }).catch(() => {})
      if (report) {
        await startOpenPreview(c, l, recheck, report, existing.pageContextId, verify, home, run).finish()
      }
      return l.accountId ? ('managed' as const) : ('local' as const)
    }
    const result = z
      .object({
        pageContextId: z.string().min(1),
        accountId: z.string().optional(),
        accountSite: z.string().optional()
      })
      .safeParse(
        await run('page.open', {
          url: home,
          ...(l.accountId ? { accountId: l.accountId } : { sessionGroup: 'default' }),
          taskSpeed: 'fast',
          taskDescription:
            'Open the selected platform in DSphere Browser for manual use and leave the tab open.'
        })
      )
    if (!result.success) return 'unconfirmed' as const
    const { pageContextId } = result.data
    if (
      l.accountId
        ? result.data.accountId !== l.accountId || result.data.accountSite !== 'own'
        : !!result.data.accountId
    ) {
      await run('agent.work.finish', { pageContextId, status: 'failed', reason: 'other', keep: [] })
      return 'unconfirmed' as const
    }
    recordPageLoaded(pageContextId, home)
    try {
      if (report)
        await startOpenPreview(c, l, recheck, report, pageContextId, verify, home, run).finish()
    } finally {
      await run('agent.work.finish', { pageContextId, status: 'succeeded', keep: [pageContextId] })
    }
    return l.accountId ? ('managed' as const) : ('local' as const)
  })
}
