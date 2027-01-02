import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { setTimeout as delay } from 'node:timers/promises'
import { platforms } from '../src/shared/catalog'
import { platformTrendSources } from '../src/shared/trends'
import { extractTrendingTopics } from '../src/features/social/platformTrends'
import { Scheduler } from '../src/main/runtime/core/scheduler'
import { fixture } from './support'
import type { Event as DesktopEvent } from '../src/shared/types'

test('every built-in platform trend source matches the embedded platform directory', () => {
  const catalogIds = new Set(platforms.map((p) => p.id))
  assert.ok(platformTrendSources.length >= 10)
  for (const source of platformTrendSources) {
    assert.ok(catalogIds.has(source.platform), `missing platform logo/meta for ${source.platform}`)
    const parsed = new URL(source.url)
    assert.ok(source.allowedOrigins.includes(parsed.origin), `${source.platform} origin mismatch`)
  }
})

test('extractTrendingTopics parses DOM and Markdown across major social platforms without inventing data', () => {
  const douyin = extractTrendingTopics(
    'douyin',
    {
      pageContextId: 'p1',
      revision: 'r1',
      url: 'https://www.douyin.com/hot',
      dom: {
        content: `<div data-e2e="search-hot-container">
          <div data-index="0" data-text="春季新品发布会"><a href="/hot/1">春季新品发布会</a><span>1256.8万</span><span>热</span></div>
          <div data-index="1" data-text="AI 视频剪辑工作流"><a href="/hot/2">AI 视频剪辑工作流</a><span>892.3万</span><span>新</span></div>
        </div>`
      }
    },
    ''
  )
  assert.deepEqual(douyin, [
    {
      rank: 1,
      topic: '春季新品发布会',
      volume: '1256.8万',
      url: 'https://www.douyin.com/hot/1',
      tag: '热'
    },
    {
      rank: 2,
      topic: 'AI 视频剪辑工作流',
      volume: '892.3万',
      url: 'https://www.douyin.com/hot/2',
      tag: '新'
    }
  ])

  const weibo = extractTrendingTopics(
    'sinaweibo',
    {
      pageContextId: 'p2',
      revision: 'r2',
      url: 'https://s.weibo.com/top/summary',
      dom: {
        content: `<table><tbody>
          <tr><td class="td-01">1</td><td class="td-02"><a href="/weibo?q=%E6%98%A5%E5%A4%A9">春天赏花攻略</a><span>4123456</span></td><td class="td-03">热</td></tr>
          <tr><td class="td-01">2</td><td class="td-02"><a href="/weibo?q=AI">开源大模型评测</a><span>2198000</span></td><td class="td-03">新</td></tr>
        </tbody></table>`
      }
    },
    ''
  )
  assert.equal(weibo.length, 2)
  assert.equal(weibo[0].topic, '春天赏花攻略')
  assert.equal(weibo[0].volume, '4123456')
  assert.equal(weibo[0].tag, '热')

  const zhihu = extractTrendingTopics(
    'zhihu',
    {
      pageContextId: 'p3',
      revision: 'r3',
      url: 'https://www.zhihu.com/hot',
      dom: {
        content: `<section class="HotItem">
          <a href="https://www.zhihu.com/question/1001"><h2 class="HotItem-title">如何评价新一代桌面自动化工具？</h2></a>
          <div class="HotItem-metrics">1842 万热度</div>
        </section>`
      }
    },
    ''
  )
  assert.equal(zhihu.length, 1)
  assert.equal(zhihu[0].topic, '如何评价新一代桌面自动化工具？')
  assert.equal(zhihu[0].volume, '1842 万热度')

  // Rendered Markdown fallback when DOM is truncated
  const mdTopics = extractTrendingTopics(
    'bilibili',
    {
      pageContextId: 'p4',
      revision: 'r4',
      url: 'https://www.bilibili.com/v/popular/all',
      dom: { content: '<div></div>', truncated: true }
    },
    `1. [自制开源机械臂全过程](https://www.bilibili.com/video/BV1xx411c7mD) 245.6万播放\n2. [独立开发者出海复盘](https://www.bilibili.com/video/BV1yy411c7mE) 118.2万播放`
  )
  assert.equal(mdTopics.length, 2)
  assert.equal(mdTopics[0].topic, '自制开源机械臂全过程')
  assert.equal(mdTopics[0].volume, '245.6万播放')
})

test('platform trends scrape without configured accounts, persist in SQLite, and auto-run in Scheduler', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Trend Desk' })).active
  assert.equal((await f.call('workspace.list', {})).accounts.length, 0)

  f.ports.detect = async () => ({
    status: 'online',
    instances: [{ id: 'ds-main', name: 'DSphere Main' }]
  })

  let mode: 'ok' | 'auth-wall' = 'ok'
  const openedUrls: string[] = []
  f.ports.session = async (_signal, _instance, run) =>
    run(async (method, args) => {
      if (method === 'page.open') {
        const u = String(args.url)
        openedUrls.push(u)
        if (mode === 'auth-wall') {
          return {
            pageContextId: 'ctx-auth',
            revision: 'rev-auth',
            url: u,
            rendered: true,
            authentication: { status: 'login-required' }
          }
        }
        return { pageContextId: 'ctx-1', revision: 'rev-1', url: u, rendered: true }
      }
      if (method === 'page.observe') {
        return {
          pageContextId: 'ctx-1',
          revision: 'rev-1',
          url: openedUrls[openedUrls.length - 1],
          rendered: true,
          dom: {
            content: `<div data-e2e="search-hot-container">
              <div data-index="0" data-text="短剧出海爆发"><a href="/hot/99">短剧出海爆发</a><span>980万</span><span>爆</span></div>
            </div>`
          }
        }
      }
      if (method === 'page.markdown') {
        return { markdown: '' }
      }
      return { ok: true }
    })

  // Scrape Douyin with zero social accounts configured
  const sample = await f.call('trends.scrape', { brand, platform: 'douyin' })
  assert.equal(sample.items.length, 1)
  assert.equal(sample.items[0].topic, '短剧出海爆发')
  assert.equal(sample.instance, 'ds-main')

  // Restart and confirm SQLite persistence
  f.restart()
  const listed = await f.call('trends.list', { brand })
  const douyin = listed.platforms.find((p) => p.platform === 'douyin')!
  assert.equal(douyin.history.length, 1)
  assert.equal(douyin.history[0].items[0].topic, '短剧出海爆发')
  assert.equal(douyin.error, null)

  // If a subsequent scrape hits an auth wall, error is recorded while previous SQLite sample stays intact
  mode = 'auth-wall'
  await assert.rejects(f.call('trends.scrape', { brand, platform: 'douyin' }), /needs-auth/)
  const afterErr = (await f.call('trends.list', { brand })).platforms.find(
    (p) => p.platform === 'douyin'
  )!
  assert.equal(afterErr.error, 'needs-auth')
  assert.equal(afterErr.history.length, 1)
  assert.equal(afterErr.history[0].items[0].topic, '短剧出海爆发')

  // Background Scheduler picks up due platform_trends automatically
  mode = 'ok'
  await f.call('trends.configure', { brand, platform: 'sinaweibo', enabled: true, intervalMinutes: 30 })
  f.app.state.db
    .prepare('UPDATE platform_trends SET due=? WHERE brand=? AND platform=?')
    .run(Date.now() - 1000, brand, 'sinaweibo')
  const scheduler = new Scheduler(f.app.state.db, async (b) => {
    const res = await f.app.dispatchForBrand(b, 'social.due', { brand: b })
    return res.ok && res.result === true
  })
  assert.ok(scheduler.dueBrands().includes(brand))
  const ran = await scheduler.tick()
  assert.equal(ran, 1)
  assert.ok(openedUrls.includes('https://s.weibo.com/top/summary'))
})

test('Trends UI auto-scrapes active platform when DSphere Browser is online and shows ranked topics', async (t) => {
  const listeners = new Set<(event: DesktopEvent) => void>()
  const f = fixture(t)
  await f.call('workspace.create', { name: 'Editorial' })

  f.ports.detect = async () => ({
    status: 'online',
    instances: [{ id: 'ds-live', name: 'DSphere Live' }]
  })
  f.ports.session = async (_signal, _instance, run) =>
    run(async (method, args) => {
      if (method === 'page.open') {
        return { pageContextId: 'ctx-ui', revision: 'rev-ui', url: String(args.url), rendered: true }
      }
      if (method === 'page.observe') {
        return {
          pageContextId: 'ctx-ui',
          revision: 'rev-ui',
          url: 'https://www.douyin.com/hot',
          rendered: true,
          dom: {
            content: `<div data-e2e="search-hot-container">
              <div data-index="0" data-text="桌面智能体效率革命"><a href="/hot/1">桌面智能体效率革命</a><span>1520万</span><span>热</span></div>
              <div data-index="1" data-text="春季摄影配色灵感"><a href="/hot/2">春季摄影配色灵感</a><span>640万</span></div>
            </div>`
          }
        }
      }
      if (method === 'page.markdown') return { markdown: '' }
      return { ok: true }
    })

  const dom = new JSDOM('<html><body><div id="root"></div></body></html>', {
    runScripts: 'outside-only',
    url: 'https://offline.invalid/'
  })
  const w = dom.window
  t.after(() => w.close())
  Object.assign(w, {
    social: {
      dirty: () => {},
      close: () => {},
      cancel: (id?: string) => f.app.cancel(id),
      respondConfirm: () => {},
      on: (notify: (event: DesktopEvent) => void) => {
        listeners.add(notify)
        return () => listeners.delete(notify)
      },
      call: (op: string, data: unknown) =>
        op === 'agent.scan'
          ? Promise.resolve({ ok: true, result: [] })
          : f.app.dispatch({ op, v: 1, data })
    }
  })

  const js = readdirSync('out/renderer/assets').find((n) => n.endsWith('.js'))!
  const source = readFileSync('out/renderer/assets/' + js, 'utf8')
  w.eval(source.replaceAll('import.meta.url', '"https://offline.invalid/entry.js"'))
  const doc = w.document

  async function waitFor(fn: () => boolean, label: string) {
    for (let i = 0; i < 120; i++) {
      await delay(15)
      if (fn()) return
    }
    assert.fail(`Timed out waiting for ${label}: ${doc.body.textContent?.slice(-300)}`)
  }

  await waitFor(() => !!doc.querySelector('[aria-busy=false]'), 'initial load')

  const trendsBtn = Array.from(doc.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === 'Trends'
  )
  assert(trendsBtn)
  trendsBtn.click()

  // Wait for automatic DSphere Browser scrape to populate SQLite and render the ranked topics!
  await waitFor(
    () => doc.body.textContent?.includes('桌面智能体效率革命') ?? false,
    'auto-scraped topic'
  )
  assert.match(doc.body.textContent || '', /1520万/)
  assert.match(doc.body.textContent || '', /春季摄影配色灵感/)
  assert.equal(doc.querySelector('[aria-label="Filter by account"]'), null)
  assert.ok(doc.querySelectorAll('.trendsPlatformStrip [role="tab"]').length >= 10)
})
