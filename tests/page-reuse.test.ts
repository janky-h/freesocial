import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGE_FRESHNESS_TTL_MS,
  clearPageFreshness,
  findReusablePage,
  needsReactiveReload,
  recordPageLoaded,
  sameOriginAndPath,
  shouldReloadReusedPage
} from '../src/features/social/pageReuse'
import { task } from '../src/features/social/page'
import { fixture } from './support'

test('findReusablePage enforces session isolation, skips held pages, and prefers owned tabs', async () => {
  const pages = [
    {
      pageContextId: 'held-tab',
      url: 'https://www.douyin.com/hot',
      active: true,
      owner: { kind: 'agent', mine: true },
      held: 'workflow-run',
      session: { kind: 'default' }
    },
    {
      pageContextId: 'other-agent-tab',
      url: 'https://www.douyin.com/hot',
      active: false,
      owner: { kind: 'agent', mine: false, agentName: 'other-bot' },
      session: { kind: 'default' }
    },
    {
      pageContextId: 'work-tab',
      url: 'https://www.douyin.com/hot',
      active: true,
      owner: { kind: 'agent', mine: true },
      session: { kind: 'account', accountId: 'acct_123' }
    },
    {
      pageContextId: 'person-tab',
      url: 'https://www.douyin.com/hot',
      active: true,
      owner: { kind: 'person', mine: false },
      session: { kind: 'default' }
    },
    {
      pageContextId: 'mine-tab',
      url: 'https://www.douyin.com/hot',
      active: false,
      owner: { kind: 'agent', mine: true },
      session: { kind: 'default' }
    }
  ]

  const run = async (method: string) => {
    if (method === 'pages.list') return { pages, total: pages.length }
    return {}
  }

  // Default session never touches work-tab, held-tab, or other-agent-tab, and prefers mine-tab
  const localHit = await findReusablePage(run as never, {
    matchUrl: (u) => sameOriginAndPath(u, 'https://www.douyin.com/hot')
  })
  assert.equal(localHit?.pageContextId, 'mine-tab')

  // Managed Work account ONLY matches its own accountId session
  const workHit = await findReusablePage(run as never, {
    accountId: 'acct_123',
    matchUrl: (u) => sameOriginAndPath(u, 'https://www.douyin.com/hot')
  })
  assert.equal(workHit?.pageContextId, 'work-tab')

  // Different Work accountId never reuses acct_123 or default tabs
  const otherWorkHit = await findReusablePage(run as never, {
    accountId: 'acct_999',
    matchUrl: (u) => sameOriginAndPath(u, 'https://www.douyin.com/hot')
  })
  assert.equal(otherWorkHit, null)
})

test('freshness policy distinguishes fresh TTL, stale TTL, force dedup, and reactive health checks', () => {
  clearPageFreshness()
  const t0 = 1_700_000_000_000
  const url = 'https://www.douyin.com/hot'

  // Untracked tab is treated as stale for TTL and force policies, but never for 'never'
  assert.equal(
    shouldReloadReusedPage('tab-a', url, { mode: 'ttl', ttlMs: PAGE_FRESHNESS_TTL_MS.trend }, t0),
    true
  )
  assert.equal(shouldReloadReusedPage('tab-a', url, { mode: 'force' }, t0), true)
  assert.equal(shouldReloadReusedPage('tab-a', url, { mode: 'never' }, t0), false)

  // Right after loading, both TTL and force dedup skip redundant reload
  recordPageLoaded('tab-a', url, 'r1', t0)
  assert.equal(
    shouldReloadReusedPage(
      'tab-a',
      url,
      { mode: 'ttl', ttlMs: PAGE_FRESHNESS_TTL_MS.trend },
      t0 + 10_000
    ),
    false
  )
  assert.equal(shouldReloadReusedPage('tab-a', url, { mode: 'force' }, t0 + 10_000), false)

  // After dedup window (20s), force reloads while 2-min TTL still considers it fresh
  assert.equal(shouldReloadReusedPage('tab-a', url, { mode: 'force' }, t0 + 25_000), true)
  assert.equal(
    shouldReloadReusedPage(
      'tab-a',
      url,
      { mode: 'ttl', ttlMs: PAGE_FRESHNESS_TTL_MS.trend },
      t0 + 25_000
    ),
    false
  )

  // Once TTL expires (2m+), TTL reloads
  assert.equal(
    shouldReloadReusedPage(
      'tab-a',
      url,
      { mode: 'ttl', ttlMs: PAGE_FRESHNESS_TTL_MS.trend },
      t0 + PAGE_FRESHNESS_TTL_MS.trend + 1
    ),
    true
  )

  // Reactive health checks catch unrendered DOM, HTTP >= 400, and auth walls
  assert.equal(needsReactiveReload({ rendered: true, documentStatus: 200 }, false), false)
  assert.equal(needsReactiveReload({ rendered: false }, false), true)
  assert.equal(needsReactiveReload({ rendered: true, documentStatus: 503 }, false), true)
  assert.equal(needsReactiveReload({ rendered: true, documentStatus: 200 }, true), true)
})

test('task skips reload while fresh, reloads when stale, and performs reactive reload on HTTP 503', async () => {
  clearPageFreshness()
  const url = 'https://www.douyin.com/video/777'
  const site = {
    channel: 'douyin',
    origin: 'https://www.douyin.com',
    url,
    profile: '/user/self',
    handle: 'creator'
  }
  const openTabs: Array<{
    pageContextId: string
    url: string
    active: boolean
    owner: { kind: 'agent'; mine: boolean }
    session: { kind: 'default' }
  }> = []
  let opens = 0
  let reloads = 0
  let nextStatus = 200
  const finishedKeep: string[][] = []

  const run = async (method: string, args: Record<string, unknown>) => {
    if (method === 'pages.list') return { pages: openTabs, total: openTabs.length }
    if (method === 'page.open') {
      opens++
      const id = 'tab-' + opens
      openTabs.push({
        pageContextId: id,
        url,
        active: true,
        owner: { kind: 'agent', mine: true },
        session: { kind: 'default' }
      })
      return { pageContextId: id, url, revision: 'r1' }
    }
    if (method === 'page.action' && args.action === 'reload') {
      reloads++
      nextStatus = 200
      return { success: true, revision: 'r' + (reloads + 1), url }
    }
    if (method === 'page.observe') {
      return {
        pageContextId: args.pageContextId,
        url,
        revision: 'r' + (reloads + 1),
        documentStatus: nextStatus
      }
    }
    if (method === 'agent.work.finish') {
      finishedKeep.push((args.keep as string[]) || [])
      return { status: args.status }
    }
    return {}
  }

  // 1. First run opens tab-1 and keeps it open
  const first = await task(
    { site, decide: async (_, choices) => choices[0], run: run as never },
    'post',
    async (ctx, read) => ({ ctx, rev: (await read()).revision })
  )
  assert.equal(first.ctx, 'tab-1')
  assert.equal(opens, 1)
  assert.equal(reloads, 0)
  assert.deepEqual(finishedKeep[0], ['tab-1'])

  // 2. Immediate follow-up run (< 2 min TTL) reuses tab-1 WITHOUT reloading
  const second = await task(
    { site, decide: async (_, choices) => choices[0], run: run as never },
    'post',
    async (ctx, read) => ({ ctx, rev: (await read()).revision })
  )
  assert.equal(second.ctx, 'tab-1')
  assert.equal(opens, 1)
  assert.equal(reloads, 0)

  // 3. Once tab-1 ages past TTL, next read reloads in-place once without calling page.open
  recordPageLoaded('tab-1', url, 'r1', Date.now() - PAGE_FRESHNESS_TTL_MS.post - 5000)
  const third = await task(
    { site, decide: async (_, choices) => choices[0], run: run as never },
    'post',
    async (ctx, read) => ({ ctx, rev: (await read()).revision })
  )
  assert.equal(third.ctx, 'tab-1')
  assert.equal(opens, 1)
  assert.equal(reloads, 1)

  // 4. Even while fresh, a degraded tab (HTTP 503) triggers reactive reload and recovers
  nextStatus = 503
  const fourth = await task(
    { site, decide: async (_, choices) => choices[0], run: run as never },
    'post',
    async (ctx, read) => ({ ctx, rev: (await read()).revision })
  )
  assert.equal(fourth.ctx, 'tab-1')
  assert.equal(opens, 1)
  assert.equal(reloads, 2)
})

test('platform trends and account center skip redundant reloads while fresh and reload once stale', async (t) => {
  clearPageFreshness()
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Reuse Desk' })).active
  const { id: accId } = await f.call('account.add', {
    brand,
    platform: 'douyin',
    handle: 'creator_id',
    label: 'Creator'
  })
  await f.call('account.bindBrowser', { brand, id: accId, instance: 'ds-1' })

  f.ports.detect = async () => ({
    status: 'online',
    instances: [{ id: 'ds-1', name: 'DSphere 1' }]
  })

  const openTabs: Array<{
    pageContextId: string
    url: string
    active: boolean
    owner: { kind: 'agent'; mine: boolean }
    session: { kind: 'default' }
  }> = []
  let opens = 0
  let reloads = 0
  let focuses = 0

  f.ports.session = async (_sig, _inst, run) =>
    run(async (method, args) => {
      if (method === 'pages.list') return { pages: openTabs, total: openTabs.length }
      if (method === 'page.open') {
        opens++
        const ctx = 'ctx-' + opens
        const url = String(args.url)
        openTabs.push({
          pageContextId: ctx,
          url,
          active: true,
          owner: { kind: 'agent', mine: true },
          session: { kind: 'default' }
        })
        return { pageContextId: ctx, revision: 'r1', url, rendered: true }
      }
      if (method === 'page.focus') {
        focuses++
        return { ok: true }
      }
      if (method === 'page.action' && args.action === 'reload') {
        reloads++
        return { success: true, revision: 'r' + (reloads + 1) }
      }
      if (method === 'page.observe') {
        const tab = openTabs.find((x) => x.pageContextId === args.pageContextId)!
        if (tab.url.includes('/hot')) {
          return {
            pageContextId: tab.pageContextId,
            revision: 'r' + (reloads + 1),
            url: tab.url,
            rendered: true,
            dom: {
              content:
                '<div data-e2e="search-hot-container"><div data-index="0" data-text="热搜第一"><a href="/hot/1">热搜第一</a><span>500万</span></div></div>'
            }
          }
        }
        return {
          pageContextId: tab.pageContextId,
          revision: 'r' + (reloads + 1),
          url: tab.url,
          rendered: true,
          dom: {
            content:
              '<main><h1>Creator</h1><div>关注 12 粉丝 3,200</div><p>抖音号： creator_id</p><span>作品 18</span></main>'
          }
        }
      }
      if (method === 'page.markdown') return { markdown: '' }
      if (method === 'agent.work.finish') {
        assert.deepEqual(args.keep, [args.pageContextId])
        return { status: args.status }
      }
      return {}
    })

  // 1. Trend scrape opens once; immediate second scrape skips reload; stale third scrape reloads once
  await f.call('trends.scrape', { brand, platform: 'douyin' })
  assert.equal(opens, 1)
  assert.equal(reloads, 0)
  await f.call('trends.scrape', { brand, platform: 'douyin' })
  assert.equal(opens, 1)
  assert.equal(reloads, 0)
  recordPageLoaded(
    'ctx-1',
    'https://www.douyin.com/hot',
    'r1',
    Date.now() - PAGE_FRESHNESS_TTL_MS.trend - 1000
  )
  await f.call('trends.scrape', { brand, platform: 'douyin' })
  assert.equal(opens, 1)
  assert.equal(reloads, 1)
  await f.call('trends.openInBrowser', { brand, platform: 'douyin' })
  assert.equal(opens, 1)
  assert.equal(focuses, 1)

  // 2. Account Center sync opens once; immediate second sync skips reload; stale third sync reloads once
  const firstProfile = await f.call('account.profileRefresh', {
    brand,
    id: accId,
    instance: 'ds-1',
    workId: null
  })
  assert.equal(firstProfile.details.followers, '3,200')
  assert.equal(opens, 2)
  assert.equal(reloads, 1)
  await f.call('account.profileRefresh', {
    brand,
    id: accId,
    instance: 'ds-1',
    workId: null
  })
  assert.equal(opens, 2)
  assert.equal(reloads, 1)
  recordPageLoaded(
    'ctx-2',
    'https://www.douyin.com/user/self?from_tab_name=main',
    'r1',
    Date.now() - PAGE_FRESHNESS_TTL_MS.account - 1000
  )
  await f.call('account.profileRefresh', {
    brand,
    id: accId,
    instance: 'ds-1',
    workId: null
  })
  assert.equal(opens, 2)
  assert.equal(reloads, 2)
})
