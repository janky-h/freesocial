import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, doc } from './support'
import { register } from '../src/main/runtime/composition'
import { join } from 'node:path'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
test('registry rejects duplicates, unknown or malformed requests', async (t) => {
  const f = fixture(t)
  assert.throws(() => register({ x: 1 }, { x: 2 }))
  for (const op of ['__proto__', 'constructor', 'delivery.submit', 'workspace.create']) {
    assert.equal((await f.app.dispatch({ op, v: 1, data: { name: 'a', unexpected: true } })).ok, false)
  }
  assert.equal((await f.call('workspace.list', {})).brands.length, 0)
})
test('two brands, restart, variant independence and verified offline package', async (t) => {
  const f = fixture(t),
    call = f.call
  const brand = (await call('workspace.create', { name: '品牌 A' })).active
  const source = doc(brand)
  await call('brief.save', source)
  const account = { brand, platform: 'tiktok', label: 'My channel', handle: '@example' }
  const a = await call('account.add', account)
  await assert.rejects(call('account.add', { ...account, handle: 'Example' }), /duplicate/)
  const file = join(f.dir, '本机 photo.png')
  const bytes = readFileSync('build/icon.png')
  writeFileSync(file, bytes)
  f.ports.selectMedia = async () => file
  const image = await call('media.import', { brand })
  const variant = {
    ...doc(brand),
    body: 'Custom caption',
    source: source.id,
    account: a.id,
    attachments: [image!.id]
  }
  await call('brief.save', variant)
  await call('brief.save', { ...source, body: 'Second edition', revision: 1 })
  await assert.rejects(call('brief.save', { ...source, revision: 1 }), /stale/)
  const other = (await call('workspace.create', { name: 'Another brand' })).active
  await assert.rejects(call('brief.read', { brand, id: source.id }), /forbidden/)
  await assert.rejects(call('brief.read', { brand: other, id: source.id }), /forbidden/)
  await assert.rejects(call('brief.save', { ...doc(other), attachments: [image!.id] }), /forbidden/)
  assert.equal((await call('workspace.list', {})).drafts.length, 0)
  await call('workspace.select', { id: brand })
  await call('workspace.language', { locale: 'zh-CN' })
  f.restart()
  const snapshot = await call('workspace.list', {})
  assert.equal(snapshot.active, brand)
  assert.equal(snapshot.locale, 'zh-CN')
  assert.equal(snapshot.drafts.length, 2)
  assert.equal((await call('brief.history', { brand, id: source.id })).length, 2)
  assert.equal((await call('brief.read', { brand, id: variant.id })).body, 'Custom caption')
  const out = await call('export.prepare', { brand, id: variant.id, revision: 1 })
  const root = join(f.dir, out!.name)
  const manifest = readFileSync(join(root, 'manifest.json'), 'utf8')
  assert(!manifest.includes(f.dir) && !manifest.includes('key'))
  assert.equal(JSON.parse(manifest).target.handle, account.handle)
  assert.equal(readFileSync(join(root, 'post.md'), 'utf8'), '# ' + variant.title + '\n\n' + variant.body)
  assert.deepEqual(readFileSync(join(root, 'media-1.png')), bytes)
  assert.equal(f.app.state.db.prepare('PRAGMA integrity_check').get()!.integrity_check, 'ok')
})
test('folder cancellation or concurrent edit leaves no export behind', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Folder test' })).active
  const d = doc(brand)
  await f.call('brief.save', d)
  const request = { brand, id: d.id, revision: 1 }
  f.ports.selectFolder = async () => undefined
  assert.equal(await f.call('export.prepare', request), null)
  f.ports.selectFolder = async () => {
    await f.call('brief.save', { ...d, revision: 1 })
    return f.dir
  }
  await assert.rejects(f.call('export.prepare', request), /stale/)
  assert.equal(readdirSync(f.dir).filter((x) => x.startsWith('FreeSocial')).length, 0)
})
test('provider vault, endpoint binding, explicit consent and synthetic completion', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'A' })).active
  const profile = {
    brand,
    key: 'example-value-only',
    provider: 'openai',
    region: 'default',
    model: 'test',
    protocol: 'responses' as const,
    baseUrl: 'https://example.org/v1'
  }
  await assert.rejects(f.call('profile.save', profile), /invalid/)
  const id = await f.call('profile.save', { ...profile, provider: 'custom' })
  assert.equal(f.keys.get(id), profile.key)
  assert(!JSON.stringify(await f.call('workspace.list', {})).includes(profile.key))
  const original = global.fetch
  t.after(() => {
    global.fetch = original
  })
  let network = 0
  global.fetch = async (url, init) => {
    network++
    assert.equal(url, 'https://example.org/v1/responses')
    assert.equal(init!.redirect, 'error')
    return Response.json({ output: [{ type: 'message', content: [{ text: 'Prepared copy' }] }] })
  }
  await assert.rejects(f.call('profile.test', { brand, id }), /canceled/)
  assert.equal(network, 0)
  f.ports.confirm = async () => true
  assert.equal(await f.call('profile.write', { brand, id, prompt: 'Write a caption' }), 'Prepared copy')
  assert.equal(network, 1)
  await f.call('profile.delete', { brand, id })
  assert.equal(f.keys.size, 0)
})
