import { setTimeout as pause } from 'node:timers/promises'
import { z } from 'zod'
import type { Context } from '../../main/runtime/core/operation'
import { Issue } from '../../main/runtime/core/storage'
import { platforms } from '../../shared/catalog'
import { channelFor } from '../../shared/channels'
import type { OpenProgress, PreviewProgress } from '../../shared/types'
import type { Link } from './index'
import type { Invoke } from './ports'

export type ReportOpen = (progress: OpenProgress) => void
const evidence = z.object({
  pageContextId: z.string().min(1),
  revision: z.string().min(1).max(128),
  url: z.string().url(),
  rendered: z.boolean().optional(),
  authentication: z.object({ status: z.string() }).optional(),
  accountId: z.string().optional(),
  accountSite: z.string().optional()
})
const waitResult = z.object({
  pageContextId: z.string(),
  until: z.literal('settled'),
  outcome: z.enum(['met', 'timed-out'])
})

export type ReportPreview = (progress: PreviewProgress) => void

function createCapture(
  link: Link,
  pageContextId: string,
  signal: AbortSignal,
  check: () => void,
  report: ReportPreview,
  allowed: (url: string) => boolean
) {
  return async function capture(run: Invoke) {
    check()
    const result = evidence.safeParse(
      await run('page.observe', { pageContextId, observationMode: 'compact' }, undefined, signal)
    )
    if (!result.success) return 'blocked'
    const page = result.data
    if (
      page.pageContextId !== pageContextId ||
      (page.accountId && page.accountId !== link.accountId) ||
      page.accountSite === 'other'
    )
      return 'blocked'
    if (page.url === 'about:blank' || page.rendered === false) return 'loading'
    if (!allowed(page.url)) return 'blocked'
    if (page.authentication && page.authentication.status !== 'no-wall') return 'auth'
    check()
    try {
      const jpeg = await run(
        'page.visual.observe',
        { pageContextId, expectedRevision: page.revision },
        undefined,
        signal
      )
      check()
      if (typeof jpeg !== 'string' || !jpeg.length || jpeg.length > 349528) return 'blocked'
      report({ stage: 'frame', jpeg, at: Date.now() })
      return 'captured'
    } catch (e) {
      check()
      // A repaint can invalidate a revision. Read fresh evidence on the next pass.
      return e instanceof Issue && e.code === 'denied' ? 'blocked' : 'missed'
    }
  }
}

// The sync owns the tab. Never open a second page or keep a frame loop alive after cleanup.
export function startSyncPreview(
  c: Context,
  link: Link,
  recheck: () => void,
  report: ReportPreview,
  pageContextId: string,
  run: Invoke,
  allowed: (url: string) => boolean
) {
  const stop = new AbortController()
  const finish = new AbortController()
  const signal = AbortSignal.any([c.signal, stop.signal])
  const wake = AbortSignal.any([signal, finish.signal])
  function check() {
    signal.throwIfAborted()
    recheck()
  }
  const capture = createCapture(link, pageContextId, signal, check, report, allowed)
  async function stream() {
    report({ stage: 'preview' })
    while (!signal.aborted) {
      const final = finish.signal.aborted
      if (final && finish.signal.reason === false) return
      check()
      const frame = await capture(run).catch(() => 'missed' as const)
      check()
      if (frame === 'blocked' || frame === 'auth') {
        report({ stage: 'preview-unavailable' })
        if (frame === 'blocked') return
      } else if (frame === 'loading') report({ stage: 'preview' })
      if (final || (finish.signal.aborted && frame === 'captured')) return
      if (!wake.aborted) await pause(750, undefined, { signal: wake }).catch(() => {})
    }
  }
  const active = stream().catch(() => {
    if (!signal.aborted) report({ stage: 'preview-unavailable' })
  })
  return async (success: boolean) => {
    // Drain a pending preview before ending the DSphere task. Only success requests a final frame.
    finish.abort(success)
    const timer = setTimeout(() => stop.abort(), 2000)
    try {
      await active
    } finally {
      clearTimeout(timer)
      stop.abort()
    }
  }
}

// Opening, settling and verification share the job deadline. Only one screenshot
// is in flight. The browser may paint many times before a managed open completes.
export function startOpenPreview(
  c: Context,
  link: Link,
  recheck: () => void,
  report: ReportOpen,
  pageContextId: string,
  verify: () => Promise<void>,
  address?: string,
  invoke?: Invoke
) {
  const platform = platforms.find((p) => p.id === link.platform)
  const destinations = address
    ? [address]
    : [platform?.home, platform?.accountCenter, channelFor(link.platform)?.compose]
  const origins = destinations.flatMap((url) => (url ? [new URL(url).origin] : []))
  const stop = new AbortController()
  const signal = AbortSignal.any([c.signal, stop.signal])
  let opening = true
  let checked = false
  let verification: Promise<void> | undefined
  let hasFrame = false
  let unavailable = false
  function hidePreview() {
    if (!unavailable) report({ stage: 'preview-unavailable' })
    unavailable = true
    hasFrame = false
  }
  function check() {
    signal.throwIfAborted()
    recheck()
  }
  function verifyOnce() {
    if (!verification) {
      check()
      verification = verify().finally(() => {
        checked = true
      })
      // finish() awaits the result, including a cancellation during the stream.
      void verification.catch(() => {})
    }
    return verification
  }
  const capture = createCapture(link, pageContextId, signal, check, report, (url) =>
    origins.includes(new URL(url).origin)
  )
  async function stream(run: Invoke) {
    while (!signal.aborted) {
      const frame = await capture(run)
      check()
      if (frame === 'captured') {
        hasFrame = true
        unavailable = false
      }
      if (frame === 'blocked' || frame === 'auth') hidePreview()
      if (checked || frame === 'blocked' || (frame === 'auth' && !opening)) return
      if (opening || verification || frame === 'loading' || frame === 'auth') {
        await pause(750, undefined, { signal })
        continue
      }
      check()
      const wait = waitResult.safeParse(
        await run('page.wait', { pageContextId, until: 'settled', timeoutMs: 1000 }, undefined, signal)
      )
      if (!wait.success || wait.data.pageContextId !== pageContextId) return
      if (wait.data.outcome === 'met') void verifyOnce()
    }
  }
  report({ stage: 'preview' })
  const active = (invoke ? stream(invoke) : c.ports.session(signal, link.instance, stream)).catch(() => {
    // A missing preview must not undo a successful open.
  })
  return {
    pageContextId,
    async finish() {
      opening = false
      await active
      check()
      if (!hasFrame) hidePreview()
      await verifyOnce()
    },
    async stop() {
      stop.abort()
      await active
    }
  }
}
