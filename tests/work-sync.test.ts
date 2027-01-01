import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'
test('import, independently choose names and remarks, reject stale sync and unlink locally', async (t) => {
  const f = fixture(t),
    brand = (await f.call('workspace.create', { name: 'Studio' })).active
  const remote = {
    accountId: 'one',
    appId: 'social',
    appName: 'TikTok',
    accountName: 'Morning',
    allowedActions: ['get', 'update'],
    enabled: true
  }
  let remark = 'Initial',
    writes = 0
  const item = { brand, instance: 'browser', appId: remote.appId, accountId: remote.accountId }
  f.ports.work = async (_, __, op, params, key) => {
    if (op === 'get') return { account: remote, remark }
    assert.equal(op, 'update')
    assert(key)
    assert.deepEqual(params.patch, { account: 'New name', remark: 'Edited' })
    writes++
    remote.accountName = 'New name'
    remark = 'Edited'
    return { saved: true }
  }
  const id = await f.call('work.import', { ...item, accountName: remote.accountName, handle: 'public' })
  await assert.rejects(
    f.call('work.import', { ...item, accountName: remote.accountName, handle: 'second' }),
    /duplicate/
  )
  const target = { ...item, id }
  const preview = await f.call('work.preview', target)
  assert.equal(preview.baseName, 'Morning')
  const push = {
    ...target,
    local: 'Edited',
    remote: remark,
    name: 'New name',
    accountName: remote.accountName,
    token: preview.token,
    direction: 'push' as const
  }
  await assert.rejects(f.call('work.apply', push), /canceled/)
  f.ports.confirmWork = async () => true
  await f.call('work.apply', push)
  await assert.rejects(f.call('work.apply', push), /stale/)
  const next = await f.call('work.preview', target)
  assert.equal(next.baseName, 'New name')
  remote.accountName = 'Evening'
  remark = 'Evening note'
  await f.call('work.apply', {
    ...push,
    direction: 'pull',
    token: next.token,
    remote: remark,
    accountName: remote.accountName
  })
  f.restart()
  const state = await f.call('workspace.list', {})
  assert.equal(state.accounts.length, 1)
  assert.equal(state.accounts[0].label, 'Evening')
  assert.equal(state.accounts[0].remark, remark)
  assert.equal(state.accounts[0].handle, 'public')
  await f.call('work.unlink', { brand, id, accountId: 'one' })
  assert.equal((await f.call('workspace.list', {})).accounts[0].workId, null)
  assert.equal(writes, 1)
})
test('Work creation uses the trusted form once and reconciles the operation across restart', async (t) => {
  const f = fixture(t),
    brand = (await f.call('workspace.create', { name: 'Studio' })).active
  const { id } = await f.call('account.add', {
    brand,
    platform: 'tiktok',
    label: 'Daily',
    handle: 'public'
  })
  const args = { brand, id, instance: 'browser', appId: 'social', remark: 'Reviewed' }
  const app = { appId: 'social', appName: 'TikTok', canCreate: true }
  let created = 0
  f.ports.work = async (_, __, op, a, key) => {
    if (op === 'options.get') return { apps: [app], blockedReasons: [] }
    if (op === 'create') {
      assert.deepEqual(a, {
        account: 'Daily',
        appId: 'social',
        reviewConfiguration: true,
        remark: 'Reviewed'
      })
      assert(key)
      created++
      return { status: 'waiting-user', operationId: 'form' }
    }
    if (op === 'operations.get') {
      assert.deepEqual(a, { operationId: 'form' })
      return { status: 'succeeded', accountId: 'verified' }
    }
    assert.equal(op, 'get')
    return {
      account: {
        ...app,
        accountId: 'verified',
        accountName: 'Daily',
        allowedActions: ['get'],
        enabled: true
      },
      remark: args.remark
    }
  }
  assert.deepEqual(await f.call('work.apps', { brand, id, instance: 'browser' }), [app])
  await assert.rejects(f.call('work.create', args), /canceled/)
  f.ports.confirmWork = async () => true
  assert.equal(await f.call('work.create', args), false)
  f.restart()
  assert.equal(await f.call('work.create', args), true)
  assert.equal((await f.call('workspace.list', {})).accounts[0].workId, 'verified')
  assert.equal(created, 1)
})
