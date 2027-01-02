import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fixture } from './support'
import { videoTools } from '../src/features/video/encode'
import { renderSolidThemePng } from '../src/features/assets'
import { parsePlan, type Cut } from '../src/features/video/storyboard'

const shot = {
  caption: '海岸',
  direction: 'A wide ocean view',
  durationMs: 1000,
  takes: [] as string[],
  startMs: 0,
  muted: false,
  fit: 'contain' as const
}
const cut: Cut = { title: '海岸', shape: '1:1', script: 'On the coast', shots: [shot] }
const png = new Uint8Array(renderSolidThemePng(720, 720, [80, 100, 100], [40, 80, 170]))
test('video plans, scoped takes, stale edits, removal and restart', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'A' })).active
  const asset = await f.call('media.create', { brand, kind: 'png', bytes: png })
  const draft = {
    brand,
    id: randomUUID(),
    revision: 0,
    cut: { ...cut, shots: [{ ...shot, takes: [asset.id] }] }
  }
  const first = await f.call('video.save', draft)
  await assert.rejects(f.call('video.save', draft), /stale/)
  await assert.rejects(f.call('assets.delete', { brand, id: asset.id }), /stale/)
  f.restart()
  const list = await f.call('video.list', { brand })
  assert.deepEqual(list.projects[0], { ...first, renders: [] })
  const second = (await f.call('workspace.create', { name: 'B' })).active
  await assert.rejects(f.call('video.save', { ...draft, brand: second }), /forbidden/)
  await assert.rejects(f.call('video.list', { brand }), /forbidden/)
  await f.call('workspace.select', { id: brand })
  await f.call('video.save', { ...draft, cut, revision: 1 })
  await f.call('assets.delete', { brand, id: asset.id })
  assert.equal(
    parsePlan(JSON.stringify({ shots: [{ direction: 'close', caption: '蓝', durationMs: 4000 }] }))
      .length,
    1
  )
  assert.throws(() => parsePlan('{"shots":[]}'), /video-plan/)
  assert.throws(() => parsePlan(JSON.stringify({ shots: [shot] })), /video-plan/)
})
const tools = videoTools()
test(
  'real MP4 combines a card, still and trimmed sound clip, exports saved captions and cancels safely',
  { skip: !tools },
  async (t) => {
    const f = fixture(t)
    const brand = (await f.call('workspace.create', { name: 'A' })).active
    const image = await f.call('media.create', { brand, kind: 'png', bytes: png })
    const path = join(f.dir, 'test.mp4')
    execFileSync(tools!.encoder, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=blue:s=320x240:r=24',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440',
      '-t',
      '2',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      path
    ])
    f.ports.selectMedia = async () => path
    const media = await f.call('media.import', { brand })
    const id = randomUUID()
    const shots = [
      shot,
      { ...shot, takes: [image.id], durationMs: 700 },
      { ...shot, takes: [media!.id], startMs: 500, caption: 'Waves' }
    ]
    await f.call('video.save', { brand, id, revision: 0, cut: { ...cut, shots } })
    const args = { brand, id, revision: 1, runId: randomUUID(), layers: [png, png, png] }
    const canceled = f.call('video.render', args)
    assert.equal(await f.call('video.stop', { brand, runId: args.runId }), true)
    await assert.rejects(canceled, /canceled/)
    const asset = await f.call('video.render', { ...args, runId: randomUUID() })
    await f.call('video.save', { brand, id, revision: 1, cut })
    f.restart()
    assert.equal((await f.call('video.list', { brand })).projects[0].renders[0].asset, asset)
    const folder = join(f.dir, (await f.call('video.export', { brand, asset }))!)
    assert.match(
      readFileSync(join(folder, 'captions.srt'), 'utf8'),
      /00:00:01,700 --> 00:00:02,700\nWaves/
    )
    const audio = execFileSync(tools!.encoder, [
      '-v',
      'error',
      '-i',
      join(folder, 'video.mp4'),
      '-f',
      's16le',
      '-ac',
      '1',
      '-ar',
      '8000',
      '-'
    ])
    assert(audio.subarray(32000).some((b) => b > 0))
    assert.deepEqual(
      readFileSync(join(folder, 'video.mp4')),
      Buffer.from(await f.call('media.read', { brand, id: asset }))
    )
  }
)

test('storyboard approval shares only the requested script and produces an uncommitted proposal', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'A' })).active
  const engine = await f.call('profile.save', {
    brand,
    provider: 'custom',
    region: 'custom',
    model: 'planner',
    baseUrl: 'https://model.example/v1',
    protocol: 'chat-completions',
    key: 'fixture-only'
  })
  const plan = { brand, engine, shape: '9:16' as const, script: '海风' }
  const orig = globalThis.fetch
  t.after(() => {
    globalThis.fetch = orig
  })
  let count = 0
  const proposal = [{ direction: 'wide', caption: plan.script, durationMs: 4000 }]
  globalThis.fetch = async () => {
    count++
    return Response.json({ choices: [{ message: { content: JSON.stringify({ shots: proposal }) } }] })
  }
  await assert.rejects(f.call('video.plan', plan), /canceled/)
  assert.equal(count, 0)
  f.ports.approve = async (a) =>
    a.purpose === 'storyboard' && a.description === '9:16\n海风' && a.destination === 'model.example'
  assert.deepEqual(await f.call('video.plan', plan), proposal)
  assert.equal(count, 1)
  assert.deepEqual((await f.call('video.list', { brand })).projects, [])
})
