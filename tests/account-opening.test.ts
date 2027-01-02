import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { fixture } from './support'
import { viewportJpeg } from '../src/features/setup/viewportJpeg'
import type { AccountOpenEvent } from '../src/shared/types'

const context = 'one'
const frame = Buffer.from([255, 216, 255, 217])
const data = frame.toString('base64')
const content = [{ type: 'image', mimeType: 'image/jpeg', data }]
const visual = {
  sourceVerified: true,
  geometryVerified: true,
  width: 1,
  height: 1,
  mediaType: 'image/jpeg',
  sizeBytes: frame.length,
  sha256: createHash('sha256').update(frame).digest('hex'),
  redacted: true,
  redactionCount: 1
}
const receipt = { pageContextId: context, revision: 'r1', scope: 'viewport', visual }

test('only a single, verified DSphere JPEG for the requested tab and revision may reach the drawer', () => {
  const args = { pageContextId: context, expectedRevision: 'r1' }
  assert.equal(viewportJpeg(receipt, content, args), data)
  for (const change of [
    { pageContextId: 'other' },
    { revision: 'r2' },
    { scope: 'target' },
    { visual: { ...visual, sourceVerified: false } },
    { visual: { ...visual, sha256: '0'.repeat(64) } },
    { visual: { ...visual, redacted: false } },
    { authentication: { status: 'sign-in-wall' } }
  ]) {
    assert.throws(() => viewportJpeg({ ...receipt, ...change }, content, args))
  }
  assert.throws(() => viewportJpeg(receipt, [...content, ...content], args))
  assert.throws(() => viewportJpeg(receipt, [], args))
})

async function setup(t: TestContext) {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Test' })).active
  const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'Example' })
  const instance = 'local'
  await f.call('account.bindBrowser', { brand, id, instance })
  const events: AccountOpenEvent[] = []
  f.ports.accountOpenProgress = (e) => events.push(e)
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'Desk' }] })
  return { f, events, target: { brand, id, instance, workId: null, requestId: randomUUID() } }
}

test('opening emits scoped progress and live frames before releasing the one selected tab', async (t) => {
  const { f, events, target } = await setup(t)
  let opened = 0,
    observed = 0,
    finished = 0
  f.ports.session = async (_, instance, run) =>
    run(async (method, args) => {
      assert.equal(instance, target.instance)
      if (method === 'browser.sessions.list') return { sessions: [] }
      if (method === 'page.open') {
        opened++
        return { pageContextId: context }
      }
      assert.equal(args.pageContextId, context)
      if (method === 'page.observe') {
        observed++
        return {
          pageContextId: context,
          revision: 'r' + observed,
          url: 'https://www.douyin.com/jingxuan'
        }
      }
      if (method === 'page.wait') {
        assert.equal(args.until, 'settled')
        return { pageContextId: context, until: 'settled', outcome: 'met' }
      }
      if (method === 'page.visual.observe') {
        assert.equal(args.expectedRevision, 'r' + observed)
        return data
      }
      assert.equal(method, 'agent.work.finish')
      assert.deepEqual(args.keep, [context])
      assert(events.some((e) => e.progress.stage === 'frame'))
      finished++
      return {}
    })
  assert.equal(await f.call('account.open', target), 'local')
  assert.deepEqual([opened, finished], [1, 1])
  assert(observed >= 2)
  assert.equal(events.filter((e) => e.progress.stage === 'frame').length, observed)
  assert.deepEqual(
    events.filter((e) => e.progress.stage !== 'frame').map((e) => e.progress.stage),
    ['queued', 'detect', 'open', 'preview', 'verify', 'verified']
  )
  assert(
    events.every(
      (e) =>
        e.jobId === events[0].jobId &&
        e.requestId === target.requestId &&
        e.account === target.id &&
        e.brand === target.brand
    )
  )
  assert.equal(f.app.queue.list().length, 0)
})

test('an unexpected origin withholds the preview without replaying or failing a confirmed open', async (t) => {
  const { f, events, target } = await setup(t)
  const methods: string[] = []
  f.ports.session = async (_, __, run) =>
    run(async (method) => {
      methods.push(method)
      return { pageContextId: context, revision: 'r1', url: 'https://other.example/' }
    })
  assert.equal(await f.call('account.open', target), 'local')
  assert.deepEqual(methods, [
    'pages.list',
    'page.open',
    'page.observe',
    'browser.sessions.list',
    'agent.work.finish'
  ])
  assert(events.some((e) => e.progress.stage === 'preview-unavailable'))
  assert(!events.some((e) => e.progress.stage === 'frame'))
})

test('stopping preview cancels just the scoped job, preserves the opened tab and drops late frames', async (t) => {
  const { f, events, target } = await setup(t)
  let finished = false
  f.ports.session = async (_, __, run) =>
    run(async (method, args) => {
      if (method === 'page.visual.observe') {
        f.app.cancel(events[0].jobId)
        return data
      }
      if (method === 'agent.work.finish') {
        finished = true
        assert.deepEqual(args.keep, [context])
      }
      return { pageContextId: context, revision: 'r1', url: 'https://www.douyin.com/' }
    })
  await assert.rejects(f.call('account.open', target), /canceled/)
  assert(finished)
  assert(!events.some((e) => e.progress.stage === 'frame'))
})

test('managed open observes only its returned tab and never replays the open to get a preview', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Managed' })).active
  const instance = 'managed-browser'
  const record = { accountName: 'Example', accountId: 'office', appId: 'dy' }
  const events: AccountOpenEvent[] = []
  f.ports.accountOpenProgress = (e) => events.push(e)
  let opens = 0
  f.ports.work = async (_, __, op) => {
    if (op === 'open') {
      opens++
      return { status: 'running', operationId: 'request' }
    }
    if (op === 'operations.get')
      return { status: 'succeeded', operationId: 'request', accountId: 'office', pageContextId: context }
    return { account: { ...record, appName: 'Douyin', enabled: true, allowedActions: ['get', 'open'] } }
  }
  const id = await f.call('work.import', { brand, instance, ...record })
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'Managed' }] })
  f.ports.session = async (_, current, run) =>
    run(async (method, args) => {
      assert.equal(current, instance)
      if (method === 'browser.sessions.list') return { sessions: [] }
      assert.equal(method, 'page.observe')
      assert.equal(args.pageContextId, context)
      return {
        pageContextId: context,
        url: 'https://www.douyin.com/',
        revision: 'r1',
        authentication: { status: 'sign-in-wall' }
      }
    })
  assert.equal(
    await f.call('account.open', { brand, instance, id, workId: 'office', requestId: randomUUID() }),
    'managed'
  )
  assert.equal(opens, 1)
  assert.deepEqual(
    events.map((e) => e.progress.stage),
    [
      'queued',
      'detect',
      'access',
      'open',
      'confirm',
      'preview',
      'preview-unavailable',
      'verify',
      'verified'
    ]
  )
})
