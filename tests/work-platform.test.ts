import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'
test('Work never associates an unknown or different platform with a local account', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Sample' })).active
  const { id } = await f.call('account.add', {
    brand,
    platform: 'linkedin',
    label: 'Sample',
    handle: 'sample'
  })
  const target = { brand, id, appId: 'one', instance: 'browser', accountId: 'sample' }
  for (const appName of ['Other app', 'Facebook', 'professional']) {
    const remote = {
      accountId: 'sample',
      appId: 'one',
      appName,
      accountName: 'Sample',
      enabled: true,
      allowedActions: ['get', 'update']
    }
    let writes = 0
    f.ports.work = async (_, __, op) => {
      if (op === 'update') writes++
      return { account: remote, remark: '' }
    }
    await assert.rejects(f.call('work.preview', target), /denied/)
    await assert.rejects(
      f.call('work.apply', {
        ...target,
        accountName: 'Sample',
        local: '',
        remote: '',
        direction: 'pull'
      }),
      /denied/
    )
    assert.equal(writes, 0)
  }
})
