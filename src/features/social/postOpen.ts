import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { Issue, requireThat } from '../../main/runtime/core/storage'
import type { Context } from '../../main/runtime/core/operation'
import type { Invoke } from './ports'

class InterruptedOpen extends Issue {
  constructor(
    unsent: boolean,
    readonly waitMs: number
  ) {
    super(unsent ? 'browser-disconnected' : 'page-open-unknown')
  }
}

export function pageOpenFailure(raw: unknown): Issue {
  const failure = z
    .object({
      ok: z.literal(false),
      error: z.object({
        code: z.string(),
        dispatchStatus: z.string().optional(),
        details: z.object({ retryAfterMs: z.coerce.number().int().nonnegative().optional() }).optional()
      })
    })
    .safeParse(raw)
  if (!failure.success) return new Issue('page-open-unknown')
  const { code, dispatchStatus, details } = failure.data.error
  if (code === 'POLICY_DENIED') return new Issue('denied')
  const offline = ['EXTENSION_OFFLINE', 'INSTANCE_NOT_FOUND', 'BROWSER_UNAVAILABLE'].includes(code)
  if (offline || code === 'OUTCOME_UNKNOWN' || code === 'TIMEOUT') {
    return new InterruptedOpen(
      offline && dispatchStatus === 'not-dispatched',
      details?.retryAfterMs ?? 1000
    )
  }
  return new Issue(dispatchStatus === 'not-dispatched' ? 'page-open-failed' : 'page-open-unknown')
}

export async function waitForBoundBrowser(
  ctx: Context,
  instance: string,
  interruption: InterruptedOpen
) {
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(15_000)])
  if (interruption.waitMs > 15000) throw interruption
  try {
    for (let i = 0; i < 6; i++) {
      await delay(i === 0 ? interruption.waitMs : 1500, undefined, { signal })
      const status = await ctx.ports.detect(signal)
      signal.throwIfAborted()
      if (status.instances.some((row) => row.id === instance)) return
      if (status.status === 'browser-incompatible') throw new Issue('browser-incompatible')
    }
  } catch (error) {
    ctx.signal.throwIfAborted()
    if (error instanceof Issue) throw error
  }
  throw interruption
}

// An interrupted open may already have created a tab. Never replay it or attach by URL alone.
export function withPostOpenRecovery(
  run: Invoke,
  reconnect: (error: InterruptedOpen) => Promise<void>,
  recheck: () => void
): Invoke {
  return async (method, args, key, deadline) => {
    if (method !== 'page.open' || args.taskKind !== 'collection') return run(method, args, key, deadline)
    const requestKey = key ?? randomUUID()
    const taskDescription = args.taskDescription + ' [FreeSocial ' + randomUUID() + ']'
    const open = () => run('page.open', { ...args, taskDescription }, requestKey, deadline)
    try {
      return await open()
    } catch (error) {
      if (!(error instanceof InterruptedOpen)) throw error
      recheck()
      await reconnect(error)
      recheck()
      if (error.code === 'browser-disconnected') return open()
      const state = z
        .object({
          state: z.literal('running'),
          task: z.object({ status: z.literal('running'), description: z.literal(taskDescription) }),
          pages: z.tuple([
            z.object({ pageContextId: z.string().min(1), attention: z.array(z.string()).length(0) })
          ])
        })
        .safeParse(await run('agent.work.state', {}).catch(() => null))
      recheck()
      if (!state.success) throw error
      const { pageContextId } = state.data.pages[0]
      const page = await run('page.observe', { pageContextId, observationMode: 'dom' }).catch(() => null)
      recheck()
      const verified = z
        .object({
          pageContextId: z.literal(pageContextId),
          url: z.string(),
          accountId: z.string().optional(),
          accountSite: z.string().optional()
        })
        .safeParse(page)
      requireThat(
        verified.success &&
          verified.data.url === args.url &&
          verified.data.accountId === args.accountId &&
          (args.accountId ? verified.data.accountSite === 'own' : verified.data.accountSite !== 'other'),
        'page-open-unknown'
      )
      return page
    }
  }
}
