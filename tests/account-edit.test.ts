import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'

test('local account edits retain identity and reject duplicate handles, stale names and cross-workspace updates', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Writer' })).active
  const { id } = await f.call('account.add', {
    brand,
    platform: 'douyin',
    label: 'Ferry',
    handle: 'bay'
  })
  const before = { label: 'Ferry', handle: 'bay' }
  const fields = { brand, id, platform: 'douyin', before, label: 'Harbor', handle: 'dawn' }
  await f.call('account.add', { brand, platform: 'douyin', label: 'Evening', handle: 'dusk' })
  await assert.rejects(f.call('account.update', { ...fields, handle: '@DUSK' }), /duplicate/)
  await assert.rejects(f.call('account.update', { ...fields, platform: 'tiktok' }), /forbidden/)
  assert.equal(await f.call('account.update', fields), id)
  await assert.rejects(f.call('account.update', { ...fields, label: 'Outdated' }), /stale/)
  f.restart()
  const saved = (await f.call('workspace.list', {})).accounts.find((a) => a.id === id)!
  assert.equal(saved.label, 'Harbor')
  assert.equal(saved.handle, 'dawn')
  const other = (await f.call('workspace.create', { name: 'Other' })).active
  await assert.rejects(f.call('account.update', { ...fields, brand: other }), /forbidden/)
})
