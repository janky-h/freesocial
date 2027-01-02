import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './support'
import type { OpenProgress } from '../src/shared/types'

const instance = 'desk'
const pageContextId = 'selected'
const url = 'https://www.douyin.com/'
const online = { status: 'online', instances: [{ id: instance, name: 'Desk' }] }

test('a slow page keeps streaming past four images and keeps the original tab until verification finishes', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Local' })).active
  const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'Studio' })
  await f.call('account.bindBrowser', { brand, id, instance })
  const stages: string[] = []
  let waits = 0,
    opens = 0,
    views = 0,
    finish = 0
  f.ports.detect = async () => online
  f.ports.accountOpenProgress = (e) => stages.push(e.progress.stage)
  f.ports.session = async (_, __, run) =>
    run(async (method, args) => {
      if (method === 'page.open') {
        opens++
        return { pageContextId }
      }
      if (method === 'browser.sessions.list') return { sessions: [] }
      assert.equal(args.pageContextId, pageContextId)
      if (method === 'page.observe') return { pageContextId, url, revision: String(++views) }
      if (method === 'page.visual.observe') {
        assert.equal(args.expectedRevision, String(views))
        return '/9j/2Q=='
      }
      if (method === 'page.wait') {
        assert.equal(args.until, 'settled')
        return { pageContextId, until: 'settled', outcome: ++waits < 7 ? 'timed-out' : 'met' }
      }
      assert.equal(method, 'agent.work.finish')
      assert(stages.includes('verified'))
      assert.deepEqual(args.keep, [pageContextId])
      finish++
      return {}
    })
  assert.equal(
    await f.call('account.open', { brand, id, instance, workId: null, requestId: randomUUID() }),
    'local'
  )
  assert.equal(stages.slice(0, stages.indexOf('verify')).filter((s) => s === 'frame').length, 7)
  assert(stages.slice(stages.indexOf('verify')).includes('frame'))
  assert.deepEqual([opens, finish, waits], [1, 1, 7])
})

test('a Work tab streams during automatic sign-in and follows one operation beyond the fourth check', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Managed' })).active
  const record = { accountName: 'Studio', accountId: 'office', appId: 'dy' }
  let opens = 0,
    reads = 0
  const progress: OpenProgress[] = []
  f.ports.accountOpenProgress = (e) => progress.push(e.progress)
  f.ports.detect = async () => online
  f.ports.work = async (_, __, op, args) => {
    const receipt = {
      status: 'succeeded',
      operationId: 'login',
      accountId: record.accountId,
      pageContextId
    }
    if (op === 'open') {
      opens++
      return { ...receipt, autofill: { status: 'running' } }
    }
    if (op === 'operations.get') {
      assert.equal(args.operationId, 'login')
      reads++
      return { ...receipt, autofill: { status: reads < 6 ? 'running' : 'succeeded' } }
    }
    return { account: { ...record, appName: 'Douyin', enabled: true, allowedActions: ['get', 'open'] } }
  }
  const id = await f.call('work.import', { brand, instance, ...record })
  f.ports.session = async (_, __, run) =>
    run(async (method, args) => {
      if (method === 'browser.sessions.list') return { sessions: [] }
      assert.equal(args.pageContextId, pageContextId)
      if (method === 'page.observe') return { pageContextId, url, revision: 'r' }
      if (method === 'page.visual.observe') return '/9j/2Q=='
      assert.equal(method, 'page.wait')
      assert.equal(reads, 6)
      return { pageContextId, until: 'settled', outcome: 'met' }
    })
  const result = await f.call('account.open', {
    brand,
    id,
    instance,
    workId: record.accountId,
    requestId: randomUUID()
  })
  assert.equal(result, 'managed')
  assert.deepEqual([opens, reads], [1, 6])
  assert(
    progress
      .slice(
        0,
        progress.findIndex((p) => p.stage === 'verify')
      )
      .filter((p) => p.stage === 'frame').length > 4
  )
})
