import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'
import { engine } from '../src/features/social/engine'

test('profile updates preserve identity, isolate keys and reject stale authorizations', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Studio' })).active
  const fields = {
    brand,
    provider: 'custom',
    region: 'custom',
    model: 'Demo',
    protocol: 'chat-completions' as const,
    baseUrl: 'https://model.example/v1',
    key: 'fixture-only'
  }
  const id = await f.call('profile.save', fields)
  const edit = { ...fields, id, revision: 1, model: 'Updated', key: '' }
  const original = await engine(f.app.state, brand, id)
  assert.deepEqual(await f.call('profile.update', edit), { id, cleanupPending: false })
  await assert.rejects(original.ask('stale step'), /stale/)
  await assert.rejects(f.call('profile.update', edit), /stale/)
  assert.equal(f.keys.get(id), fields.key)
  const moved = { ...edit, revision: 2, baseUrl: 'https://other.example/v1' }
  await assert.rejects(f.call('profile.update', moved), /invalid/)
  await assert.rejects(
    f.call('profile.update', { ...edit, revision: 2, protocol: 'responses' }),
    /invalid/
  )
  const save = f.ports.saveSecret
  f.ports.saveSecret = () => {
    throw new Error('unavailable')
  }
  await assert.rejects(f.call('profile.update', { ...moved, key: 'test-rotation' }))
  assert.equal(f.keys.get(id), fields.key)
  f.ports.saveSecret = save
  await f.call('profile.update', { ...moved, key: 'test-rotation' })
  assert.deepEqual([...f.keys.values()], ['test-rotation'])
  f.restart()
  const data = await f.call('workspace.list', {})
  assert.equal(data.profiles.length, 1)
  assert.equal(data.profiles[0].id, id)
  assert.equal(data.profiles[0].revision, 3)
  assert(!JSON.stringify(data).includes('test-rotation'))
  assert(!('vaultId' in data.profiles[0]))
  await f.call('profile.update', { ...moved, revision: 3, baseUrl: 'http://127.0.0.1:8888/v1' })
  assert.equal(f.keys.size, 0)
  const other = (await f.call('workspace.create', { name: 'Other' })).active
  await assert.rejects(
    f.call('profile.update', { ...edit, brand: other, revision: 4, key: 'test' }),
    /forbidden/
  )
})

test('upgrade preserves the existing vault association and rollback after conflicting edits', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Writer' })).active
  const config = {
    brand,
    provider: 'custom',
    region: 'custom',
    model: 'Model A',
    baseUrl: 'https://model.example/v1',
    protocol: 'responses' as const,
    key: 'test-value'
  }
  const id = await f.call('profile.save', config)
  await f.call('profile.save', { ...config, model: 'Model B', key: 'other-value' })
  f.app.state.db.exec(
    'ALTER TABLE profiles DROP COLUMN revision; ALTER TABLE profiles DROP COLUMN vaultId; PRAGMA user_version=3'
  )
  f.restart()
  const request = { ...config, id, revision: 1, key: '' }
  await assert.rejects(f.call('profile.update', { ...request, model: 'Model B' }), /duplicate/)
  await f.call('profile.update', { ...request, model: 'Model C' })
  assert.equal(f.keys.get(id), config.key)
  assert.equal((await f.call('workspace.list', {})).profiles.find((p) => p.id === id)?.model, 'Model C')
  const remove = f.ports.deleteSecret
  f.ports.deleteSecret = () => {
    throw new Error('read-only file')
  }
  const rotation = await f.call('profile.update', {
    ...request,
    model: 'Model C',
    revision: 2,
    key: 'replacement'
  })
  assert.deepEqual(rotation, { id, cleanupPending: true })
  f.ports.deleteSecret = remove
  await f.call('profile.delete', { brand, id })
  assert(![...f.keys.values()].includes('replacement'))
  assert.equal(f.keys.get(id), config.key)
})
