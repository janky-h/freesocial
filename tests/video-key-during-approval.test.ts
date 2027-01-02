import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './video-provider-fixture'
test('approval cannot cross a key replacement and a denied Singapore request is terminal', async (t) => {
  const { f, input, args, brand, id } = await setup(t)
  let url = ''
  globalThis.fetch = async (raw) => {
    url = String(raw)
    return new Response(null, { status: 403 })
  }
  let reads = 0
  const read = f.ports.readSecret
  f.ports.readSecret = (slot) => {
    reads++
    return read(slot)
  }
  f.ports.approve = async () => {
    await f.call('video.key', { ...input, revision: 1, region: 'singapore', key: 'other-token' })
    return true
  }
  await assert.rejects(f.call('video.generate', args), /stale/)
  assert.equal(url, '')
  assert.equal(reads, 0)
  assert.equal((await f.call('video.tasks', { brand, id })).length, 0)
  f.ports.approve = async () => true
  await assert.rejects(f.call('video.generate', { ...args, configRevision: 2 }), /video-access/)
  assert.equal(url, 'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks')
  assert.equal((await f.call('video.tasks', { brand, id }))[0].status, 'failed')
})
