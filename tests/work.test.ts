import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'
test('Work preview, pull, confirmed push, conflict and pending write recovery', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Work' })).active
  const account = await f.call('account.add', {
    brand,
    platform: 'linkedin',
    label: 'Production',
    handle: 'prod'
  })
  const target = { brand, id: account.id, appId: 'app1', instance: 'browser1', accountId: 'channel1' }
  const remote = {
    accountId: 'channel1',
    appId: 'app1',
    appName: 'LinkedIn',
    accountName: 'Production',
    enabled: true,
    allowedActions: ['get', 'update']
  }
  let writes = 0,
    remark = 'Work value',
    lose = false
  f.ports.work = async (_, instance, op, params, key) => {
    assert.equal(instance, target.instance)
    if (op === 'list') return { records: [remote], total: 1 }
    if (op === 'get') return { account: remote, remark }
    writes++
    assert(key)
    assert.deepEqual(Object.keys(params.patch as object), ['remark'])
    if (lose) throw new Error('timeout')
    remark = (params.patch as { remark: string }).remark
    return { saved: true }
  }
  assert.equal((await f.call('work.list', { brand, instance: target.instance, page: 1 })).total, 1)
  const preview = await f.call('work.preview', target)
  assert.equal(preview.remote.remark, remark)
  const change = { ...target, accountName: remote.accountName, local: '', remote: remark }
  await f.call('work.apply', { ...change, direction: 'pull' })
  assert.equal((await f.call('work.preview', target)).local, remark)
  assert.equal(writes, 0)
  const push = { ...change, direction: 'push' as const, local: 'Caption team' }
  await assert.rejects(f.call('work.apply', push), /canceled/)
  f.ports.confirmWork = async () => true
  await assert.rejects(f.call('work.apply', { ...push, remote: 'stale' }), /stale/)
  assert.equal(writes, 0)
  await f.call('work.apply', push)
  assert.equal(writes, 1)
  assert.equal(remark, push.local)
  lose = true
  const uncertain = { ...push, local: 'Updated', remote: remark }
  await assert.rejects(f.call('work.apply', uncertain), /unexpected/)
  f.restart()
  await assert.rejects(f.call('work.apply', uncertain), /unexpected/)
  assert.equal(writes, 2)
  assert((await f.call('work.preview', target)).pending)
  remark = uncertain.local
  assert(!(await f.call('work.preview', target)).pending)
  assert.equal(writes, 2)
})
