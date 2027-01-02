import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Context } from '../../main/runtime/core/operation'
import { requireThat } from '../../main/runtime/core/storage'
import { platforms, workPlatform } from '../../shared/catalog'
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

async function openManaged(c: Context, l: Link) {
  const result = receipt.safeParse(
    await c.ports.work(c.signal, l.instance, 'open', { accountId: l.accountId }, randomUUID())
  )
  requireThat(result.success, 'connection')
  let record = result.data
  requireThat(record.status !== 'denied', 'denied')
  if (record.status === 'open-limit') return 'limit' as const
  if (record.accountId) requireThat(record.accountId === l.accountId, 'denied')
  // An uncertain open may already have created a tab. Only read the same operation.
  if (
    record.operationId &&
    (['running', 'outcome-unknown'].includes(record.status) || record.autofill?.status === 'running')
  ) {
    const operationId = record.operationId
    const next = receipt.safeParse(
      await c.ports.work(c.signal, l.instance, 'operations.get', { operationId })
    )
    requireThat(next.success && next.data.operationId === operationId, 'connection')
    record = { ...record, ...next.data }
  }
  if (record.accountId) requireThat(record.accountId === l.accountId, 'denied')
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

export async function openAccount(c: Context, l: Link, recheck: () => void) {
  let browser = await c.ports.detect(c.signal)
  if (!browser.instances.length && browser.installation === 'detected' && c.ports.launchBrowser) {
    recheck()
    browser = await c.ports.launchBrowser(c.signal)
  }
  if (!browser.instances.some((i) => i.id === l.instance)) return 'offline' as const
  recheck()
  if (l.bindingKind === 'work') {
    await checkWorkAccess(c, l)
    recheck()
    return openManaged(c, l)
  }

  // A local binding identifies an instance, never a managed Work account.
  const home = platforms.find((p) => p.id === l.platform)?.home
  requireThat(home && new URL(home).protocol === 'https:', 'unsupported')
  return c.ports.session(c.signal, l.instance, async (run) => {
    recheck()
    const result = z.object({ pageContextId: z.string().min(1) }).safeParse(
      await run('page.open', {
        url: home,
        sessionGroup: 'default',
        taskSpeed: 'fast',
        taskDescription:
          'Open the selected platform in DSphere Browser for manual use and leave the tab open.'
      })
    )
    if (!result.success) return 'unconfirmed' as const
    const { pageContextId } = result.data
    await run('agent.work.finish', { pageContextId, status: 'succeeded', keep: [pageContextId] })
    return 'local' as const
  })
}
