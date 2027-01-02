import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'
import { parseWorkReply } from '../src/features/setup/connector'
import { platforms } from '../src/shared/catalog'

const instance = 'bound'
const online = { status: 'online', instances: [{ id: instance, name: 'Bound' }] }

async function local(t: TestContext) {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Desk' })).active
  const { id } = await f.call('account.add', {
    brand,
    platform: 'douyin',
    handle: 'example',
    label: 'Local'
  })
  const target = { brand, id, instance, workId: null }
  await f.call('account.bindBrowser', { brand, id, instance })
  f.ports.detect = async () => online
  return { f, target }
}

async function managed(t: TestContext) {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Desk' })).active
  const remote = {
    accountId: 'acc-office',
    accountName: 'Office',
    appId: 'social',
    appName: 'Zhihu',
    enabled: true,
    allowedActions: ['get', 'open']
  }
  f.ports.work = async () => ({ account: remote })
  f.ports.detect = async () => online
  const { accountName, accountId, appId } = remote
  const id = await f.call('work.import', {
    brand,
    instance,
    accountName,
    accountId,
    appId,
    handle: 'office'
  })
  return { f, remote, target: { brand, id, instance, workId: accountId } }
}

test('local open uses the stored instance and directory home, keeps the tab and leaves verification unchanged', async (t) => {
  const { f, target } = await local(t)
  const calls: string[] = []
  f.ports.session = async (_, current, run) => {
    assert.equal(current, instance)
    return run(async (method, args) => {
      calls.push(method)
      if (method === 'pages.list') return { pages: [], total: 0 }
      if (method === 'page.open') {
        assert.equal(args.url, platforms.find((p) => p.id === 'douyin')!.home)
        assert.equal(args.sessionGroup, 'default')
        assert(!('accountId' in args))
        return { pageContextId: 'p1' }
      }
      assert.deepEqual(args, { pageContextId: 'p1', status: 'succeeded', keep: ['p1'] })
      return {}
    })
  }
  assert.equal(await f.call('account.open', target), 'local')
  assert.deepEqual(calls, ['pages.list', 'page.open', 'agent.work.finish'])
  assert.equal((await f.call('workspace.list', {})).accounts[0].sessionStatus, 'unchecked')
})

test('unbound, offline, stale and forged targets never open a different instance', async (t) => {
  const { f, target } = await local(t)
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: 'other', name: 'Other' }] })
  assert.equal(await f.call('account.open', target), 'offline')
  await assert.rejects(f.call('account.open', { ...target, instance: 'other' }), /stale/)
  const forged = { ...target, url: 'https://example.org/' }
  await assert.rejects(f.call('account.open', forged), /invalid/)
  f.ports.detect = async () => {
    await f.call('account.bindBrowser', { brand: target.brand, id: target.id, instance: 'other' })
    return online
  }
  await assert.rejects(f.call('account.open', target), /stale/)
  await f.call('account.bindBrowser', { brand: target.brand, id: target.id, instance: null })
  await assert.rejects(f.call('account.open', target), /denied/)
})

test('managed open verifies Work permission and never replays an uncertain request', async (t) => {
  const { f, remote, target } = await managed(t)
  const calls: string[] = []
  f.ports.work = async (_, current, method, args, key) => {
    assert.equal(current, instance)
    calls.push(method)
    if (method === 'get') return { account: remote }
    if (method === 'open') {
      assert(key)
      assert.deepEqual(args, { accountId: target.workId })
      return { status: 'running', operationId: 'op-1' }
    }
    assert.deepEqual(args, { operationId: 'op-1' })
    return parseWorkReply('operations.get', {
      ok: true,
      data: {
        status: 'succeeded',
        data: {
          operationId: 'op-1',
          accountId: target.workId,
          pageContextId: 'p2',
          status: 'succeeded',
          autofill: { status: 'failed' }
        }
      }
    })
  }
  assert.equal(await f.call('account.open', target), 'sign-in')
  assert.deepEqual(calls, ['get', 'open', 'operations.get'])
  remote.allowedActions = ['get']
  await assert.rejects(f.call('account.open', target), /denied/)
  assert.deepEqual(calls.slice(3), ['get'])
})

test('a Work acknowledgement without page evidence is not treated as a successful open', async (t) => {
  const { f, remote, target } = await managed(t)
  f.ports.work = async (_, __, method) =>
    method === 'get'
      ? { account: remote }
      : parseWorkReply('open', {
          ok: true,
          data: { status: 'succeeded', data: { accountId: target.workId, status: 'succeeded' } }
        })
  assert.equal(await f.call('account.open', target), 'unconfirmed')
  await assert.rejects(f.call('account.open', { ...target, workId: null }), /stale/)
})

test('managed open uses the exact Work link even when another instance is online', async (t) => {
  const { f, remote, target } = await managed(t)
  f.ports.detect = async () => ({
    status: 'online',
    instances: [{ id: 'other', name: 'Other' }, ...online.instances]
  })
  f.ports.work = async (_, current, method, args) => {
    assert.equal(current, instance)
    assert.deepEqual(args, { accountId: remote.accountId })
    if (method === 'get') return { account: remote }
    assert.equal(method, 'open')
    return parseWorkReply('open', {
      ok: true,
      data: {
        status: 'succeeded',
        data: {
          status: 'succeeded',
          accountId: remote.accountId,
          pageContextId: 'p1'
        }
      }
    })
  }
  assert.equal(await f.call('account.open', target), 'managed')
  assert.equal((await f.call('workspace.list', {})).accounts[0].verifiedAt, null)
})
