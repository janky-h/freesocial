import type { TestContext } from 'node:test'
import { randomUUID } from 'node:crypto'
import { fixture } from './support'
export async function setup(t: TestContext) {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Video' })).active
  const id = randomUUID()
  const shot = {
    caption: 'Local only',
    direction: 'Close-up of the tide',
    durationMs: 3200,
    takes: [],
    startMs: 0,
    muted: false,
    fit: 'cover' as const
  }
  await f.call('video.save', {
    brand,
    id,
    revision: 0,
    cut: { shape: '9:16', title: 'Coast', script: 'Private', shots: [shot] }
  })
  const input = { brand, region: 'beijing' as const, revision: 0, key: 'fixture-token' }
  const config = await f.call('video.key', input)
  const orig = globalThis.fetch
  t.after(() => {
    globalThis.fetch = orig
  })
  return { f, brand, id, input, config, args: { brand, id, revision: 1, shot: 0, configRevision: 1 } }
}
