import { z } from 'zod'
import type { Invoke } from './ports'

export const PAGE_FRESHNESS_TTL_MS = {
  trend: 2 * 60_000,
  post: 2 * 60_000,
  account: 5 * 60_000,
  explicitDedup: 20_000
} as const

export type ReloadPolicy =
  { mode: 'never' } | { mode: 'ttl'; ttlMs: number } | { mode: 'force'; dedupMs?: number }

type PageFreshness = {
  url: string
  lastLoadedAt: number
  revision?: string
}

const MAX_TRACKED_PAGES = 200
const freshness = new Map<string, PageFreshness>()

const listedPage = z.object({
  pageContextId: z.string().min(1),
  url: z.string(),
  title: z.string().optional(),
  active: z.boolean().optional(),
  owner: z
    .object({
      kind: z.enum(['agent', 'person']),
      mine: z.boolean(),
      agentName: z.string().optional()
    })
    .optional(),
  held: z.string().optional(),
  session: z
    .object({
      kind: z.enum(['default', 'named', 'account', 'other']),
      accountId: z.string().optional(),
      sessionName: z.string().optional()
    })
    .optional()
})

const listedPages = z.object({
  pages: z.array(listedPage)
})

export type ReuseOptions = {
  matchUrl: (url: string) => boolean
  accountId?: string
}

export function sameOriginAndPath(candidate: string, target: string): boolean {
  if (candidate === target) return true
  if (!URL.canParse(candidate) || !URL.canParse(target)) return false
  const a = new URL(candidate)
  const b = new URL(target)
  const norm = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path)
  return a.origin === b.origin && norm(a.pathname) === norm(b.pathname)
}

export function recordPageLoaded(
  pageContextId: string,
  url: string,
  revision?: string,
  now = Date.now()
) {
  if (!pageContextId || !url) return
  if (freshness.has(pageContextId)) freshness.delete(pageContextId)
  freshness.set(pageContextId, { url, lastLoadedAt: now, revision })
  while (freshness.size > MAX_TRACKED_PAGES) {
    const oldest = freshness.keys().next().value
    if (oldest) freshness.delete(oldest)
    else break
  }
}

export function clearPageFreshness(pageContextId?: string) {
  if (pageContextId) freshness.delete(pageContextId)
  else freshness.clear()
}

export function isPageFresh(
  pageContextId: string,
  url: string,
  ttlMs: number,
  now = Date.now()
): boolean {
  const entry = freshness.get(pageContextId)
  if (!entry) return false
  if (!sameOriginAndPath(entry.url, url)) return false
  return now - entry.lastLoadedAt < ttlMs
}

export function shouldReloadReusedPage(
  pageContextId: string,
  url: string,
  policy: ReloadPolicy,
  now = Date.now()
): boolean {
  if (policy.mode === 'never') return false
  if (policy.mode === 'force') {
    return !isPageFresh(pageContextId, url, policy.dedupMs ?? PAGE_FRESHNESS_TTL_MS.explicitDedup, now)
  }
  return !isPageFresh(pageContextId, url, policy.ttlMs, now)
}

export function needsReactiveReload(
  observed: { rendered?: boolean; documentStatus?: number } | null | undefined,
  authWall = false
): boolean {
  if (!observed) return true
  if (observed.rendered === false) return true
  if (typeof observed.documentStatus === 'number' && observed.documentStatus >= 400) return true
  if (authWall) return true
  return false
}

/**
 * Find an already-open DSphere Browser tab that safely matches the requested URL
 * and browser session isolation boundary. Never steals a tab held by a wizard,
 * workflow run, or another active agent, and never crosses Work/default sessions.
 */
export async function findReusablePage(
  run: Invoke,
  { matchUrl, accountId }: ReuseOptions
): Promise<{ pageContextId: string; url: string } | null> {
  const raw = await run('pages.list', { limit: 50 }).catch(() => null)
  const parsed = listedPages.safeParse(raw)
  if (!parsed.success || !parsed.data.pages.length) return null

  const candidates = parsed.data.pages.filter((page) => {
    if (page.held) return false
    // Do not touch a page actively owned by another connected agent.
    if (page.owner && page.owner.kind === 'agent' && !page.owner.mine && page.owner.agentName) {
      return false
    }
    // Enforce strict session isolation between Work managed accounts and default local sessions.
    if (accountId) {
      if (page.session?.kind !== 'account' || page.session.accountId !== accountId) return false
    } else if (page.session && page.session.kind !== 'default') {
      return false
    }
    return matchUrl(page.url)
  })

  if (!candidates.length) return null

  // Prefer pages already owned by this agent, then the active tab.
  candidates.sort((a, b) => {
    const mineDelta = Number(!!b.owner?.mine) - Number(!!a.owner?.mine)
    if (mineDelta !== 0) return mineDelta
    return Number(!!b.active) - Number(!!a.active)
  })

  return { pageContextId: candidates[0].pageContextId, url: candidates[0].url }
}

/**
 * Refresh an already-open tab in place and record its updated load timestamp so
 * subsequent jobs within the freshness TTL skip redundant reloads.
 */
export async function reloadReusedPage(
  run: Invoke,
  pageContextId: string,
  taskDescription: string,
  url: string,
  fast = true
): Promise<boolean> {
  const result = await run('page.action', {
    pageContextId,
    action: 'reload',
    taskDescription,
    ...(fast ? { taskSpeed: 'fast' } : {}),
    recording: 'continue-without-recording',
    waitAfter: { until: 'settled', timeoutMs: 8000 }
  }).catch(() => null)
  if (!result || typeof result !== 'object') return false
  const receipt = result as { success?: unknown; url?: unknown; revision?: unknown }
  if (receipt.success === false) return false
  const finalUrl = typeof receipt.url === 'string' && receipt.url ? receipt.url : url
  const revision = typeof receipt.revision === 'string' ? receipt.revision : undefined
  recordPageLoaded(pageContextId, finalUrl, revision)
  return true
}
