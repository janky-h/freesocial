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

test('profile.testDraft verifies unsaved and edited profiles with confirmation, without leaking secrets to changed destinations', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'ModelTest' })).active
  let network = 0
  let authHeader = ''
  const originalFetch = globalThis.fetch
  t.after(() => {
    globalThis.fetch = originalFetch
  })
  globalThis.fetch = (async (_url, init) => {
    network++
    const headers = (init?.headers ?? {}) as Record<string, string>
    authHeader = headers.Authorization || headers['x-api-key'] || ''
    if (authHeader === 'Bearer bad-minimax') {
      return Response.json({ base_resp: { status_code: 1004, status_msg: 'login fail' } })
    }
    return Response.json({
      choices: [{ message: { content: '', reasoning_content: 'OK' } }]
    })
  }) as typeof fetch

  const draft = {
    brand,
    provider: 'minimax',
    region: 'cn',
    model: 'MiniMax-M4',
    baseUrl: 'https://api.minimax.cn/v1',
    protocol: 'chat-completions' as const,
    key: 'good-minimax'
  }

  // 1. Confirmation declined -> zero network requests
  f.ports.confirm = async () => false
  await assert.rejects(f.call('profile.testDraft', draft), /canceled/)
  assert.equal(network, 0)

  // 2. MiniMax HTTP-200 auth error envelope -> denied
  f.ports.confirm = async () => true
  await assert.rejects(f.call('profile.testDraft', { ...draft, key: 'bad-minimax' }), /denied/)
  assert.equal(network, 1)

  // 3. Successful unsaved draft test (also verifies reasoning_content fallback, zero DB/vault writes)
  const ok = await f.call('profile.testDraft', draft)
  assert.equal(ok.ok, true)
  assert.equal(ok.host, 'api.minimax.cn')
  assert.equal(ok.model, 'MiniMax-M4')
  assert.equal(typeof ok.latencyMs, 'number')
  assert.equal(authHeader, 'Bearer good-minimax')
  assert.equal((await f.call('workspace.list', {})).profiles.length, 0)
  assert.equal(f.keys.size, 0)

  // 4. Saved profile edit with empty key works for same destination, refuses changed destination
  const savedId = await f.call('profile.save', draft)
  const sameDest = await f.call('profile.testDraft', {
    ...draft,
    id: savedId,
    revision: 1,
    model: 'MiniMax-M2.7',
    key: ''
  })
  assert.equal(sameDest.ok, true)
  assert.equal(authHeader, 'Bearer good-minimax')

  await assert.rejects(
    f.call('profile.testDraft', {
      ...draft,
      id: savedId,
      revision: 1,
      region: 'global',
      baseUrl: 'https://api.minimax.io/v1',
      key: ''
    }),
    /invalid/
  )
})
