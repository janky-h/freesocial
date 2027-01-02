import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { centerPreset } from '../src/shared/accountCenter'
import { fixture } from './support'

test(
  'the sync preview uses one tab and streams past four frames until session verification',
  { timeout: 12000 },
  async (t) => {
    const f = fixture(t)
    const brand = (await f.call('workspace.create', { name: 'Preview' })).active
    const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'Harbor' })
    const requestId = randomUUID(),
      instance = 'desk'
    await f.call('account.bindBrowser', { brand, id, instance })
    let finishCheck!: () => void
    const checked = new Promise<void>((resolve) => {
      finishCheck = resolve
    })
    let frames = 0,
      verifying = false,
      closed = false,
      opens = 0
    const events: string[] = []
    f.ports.accountSyncPreview = (e) => {
      events.push(e.requestId)
      if (e.progress.stage === 'frame' && verifying && ++frames >= 5) finishCheck()
    }
    f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'Desktop' }] })
    f.ports.session = async (_, __, run) =>
      run(async (method, args) => {
        const page = { pageContextId: 'selected', url: centerPreset('douyin'), revision: 'r1' }
        if (method === 'pages.list') return { pages: [], total: 0 }
        if (method === 'page.open') {
          opens++
          return page
        }
        if (method === 'browser.sessions.list') {
          verifying = true
          await checked
          return { status: 'signed-in' }
        }
        assert.equal(args.pageContextId, 'selected')
        if (method === 'page.wait')
          return { pageContextId: 'selected', until: 'settled', outcome: 'met' }
        if (method === 'page.observe')
          return {
            ...page,
            dom: {
              content:
                '<main><h1>Harbor</h1><div>关注 0 粉丝 8</div><p>抖音号： harbor</p><span>作品 6</span></main>'
            }
          }
        if (method === 'page.visual.observe') {
          assert(!closed)
          assert.equal(args.expectedRevision, 'r1')
          return '/9j/2Q=='
        }
        assert.equal(method, 'agent.work.finish')
        assert.deepEqual(args.keep, ['selected'])
        closed = true
        return {}
      })
    const target = { brand, id, requestId, instance, workId: null, profile: true }
    const result = await f.call('account.sync', target)
    assert.equal(result.sample?.details.followers, '8')
    assert.equal(opens, 1)
    assert(closed && frames >= 5)
    assert(events.every((value) => value === requestId))
    assert(!JSON.stringify(result).includes('/9j/'))
    assert.equal(await f.call('account.center', { brand, id }), null)
  }
)
