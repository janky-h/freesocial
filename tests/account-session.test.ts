import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'

const instance = 'desktop'
function entry(kind: string, state: string, accountId?: string, observedAccountLabel?: string) {
  return {
    session: { kind, accountId },
    openPages: 1,
    sites: [{ site: 'douyin.com', state, observedAccountLabel }]
  }
}

async function setup(t: TestContext) {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Workspace' })).active
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'Desktop' }] })
  const sessions: ReturnType<typeof entry>[] = []
  const calls: string[] = []
  f.ports.session = async (_, target, run) => {
    assert.equal(target, instance)
    return run(async (method, args) => {
      calls.push(method)
      assert.deepEqual(args, { site: 'https://www.douyin.com' })
      return { sessions }
    })
  }
  async function bind(handle: string) {
    const { id } = await f.call('account.add', {
      brand,
      label: 'Brand ' + handle,
      handle,
      platform: 'douyin'
    })
    await f.call('account.bindBrowser', { brand, id, instance })
    return id
  }
  const accounts = async () => (await f.call('workspace.list', {})).accounts
  return { f, brand, sessions, calls, bind, accounts }
}

test('one Douyin session updates both local badges without claiming both accounts are signed in', async (t) => {
  const { f, brand, sessions, calls, bind, accounts } = await setup(t)
  const id = await bind('east')
  await bind('west')
  sessions.push(entry('default', 'signed-in', undefined, '@EAST'))
  assert.equal((await f.call('account.verifySession', { brand, id })).status, 'signed-in')
  assert.deepEqual(calls, ['browser.sessions.list'])
  f.restart()
  assert.deepEqual(
    (await accounts()).map((a) => a.sessionStatus),
    ['signed-in', 'mismatch']
  )
  sessions[0] = entry('default', 'signed-in', undefined, 'unmatched display name')
  await f.call('account.refreshSessions', { brand })
  assert.deepEqual(
    (await accounts()).map((a) => a.sessionStatus),
    ['browser-signed-in', 'browser-signed-in']
  )
  sessions[0] = entry('default', 'sign-in-required')
  await f.call('account.refreshSessions', { brand })
  assert.deepEqual(
    (await accounts()).map((a) => a.sessionStatus),
    ['signed-out', 'signed-out']
  )
})

test('absent, unrelated and malformed evidence never becomes a sign-out', async (t) => {
  const { f, brand, sessions, bind } = await setup(t)
  const id = await bind('main')
  const verify = async () => (await f.call('account.verifySession', { brand, id })).status
  assert.equal(await verify(), 'unchecked')
  sessions.push(
    entry('account', 'signed-in', 'another'),
    entry('named', 'signed-in'),
    entry('default', 'sign-in-required')
  )
  sessions[2].sites[0].site = 'other.example'
  assert.equal(await verify(), 'unchecked')
  f.ports.session = async (_, __, run) => run(async () => ({ sessions: [{}] }))
  assert.equal(await verify(), 'unchecked')
  f.ports.detect = async () => ({ status: 'offline', instances: [] })
  assert.equal(await verify(), 'offline')
})

test('Work verification uses the exact managed account without creating a local binding', async (t) => {
  const { f, brand, sessions, accounts } = await setup(t)
  const remote = {
    accountId: 'acc-office',
    accountName: 'Office',
    appId: 'app',
    appName: 'Douyin',
    enabled: true,
    allowedActions: ['get']
  }
  f.ports.work = async () => ({ account: remote })
  const id = await f.call('work.import', {
    brand,
    instance,
    accountId: remote.accountId,
    accountName: remote.accountName,
    appId: remote.appId,
    handle: 'office'
  })
  sessions.push(
    entry('default', 'signed-in'),
    entry('account', 'signed-in', 'acc-other'),
    entry('account', 'sign-in-required', remote.accountId)
  )
  assert.equal((await f.call('account.verifySession', { brand, id })).status, 'signed-out')
  sessions[2] = entry('account', 'signed-in', remote.accountId)
  assert.equal((await f.call('account.verifySession', { brand, id })).status, 'signed-in')
  assert.equal((await accounts())[0].browserInstance, null)
  await f.call('work.unlink', { brand, id, accountId: remote.accountId })
  const [row] = await accounts()
  assert.equal(row.instance, null)
  assert.equal(row.sessionStatus, 'unchecked')
})
