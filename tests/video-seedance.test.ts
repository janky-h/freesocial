import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { setup } from './video-provider-fixture'
import { videoTools } from '../src/features/video/encode'
import { seedanceRegions } from '../src/shared/video'
import { formatApprovalPrompt } from '../src/main/confirm'
test('regional key is write-only, scoped, replaceable, revocable and stale-safe', async (t) => {
  const { f, brand, input, config, args } = await setup(t)
  assert.deepEqual(config, { region: 'beijing', revision: 1, configured: true, cleanupPending: false })
  f.restart()
  assert.equal((await f.call('video.settings', { brand })).configured, true)
  assert.equal(
    JSON.stringify(f.app.state.db.prepare('SELECT * FROM video_connections').all()).includes(input.key),
    false
  )
  await assert.rejects(f.call('video.key', input), /stale/)
  await assert.rejects(
    f.call('video.key', { ...input, key: ' ', revision: 1, region: 'singapore' }),
    /invalid/
  )
  await f.call('video.key', { ...input, region: 'singapore', revision: 1, key: 'other-key' })
  assert.deepEqual([...f.keys.values()], ['other-key'])
  await assert.rejects(f.call('video.generate', args), /stale/)
  await f.call('video.key', { ...input, key: null, revision: 2 })
  assert.equal(f.keys.size, 0)
  const second = (await f.call('workspace.create', { name: 'Another' })).active
  assert.equal((await f.call('video.settings', { brand: second })).configured, false)
  await assert.rejects(f.call('video.settings', { brand }), /forbidden/)
})
test('approval precedes the only generation request, lost response blocks replay across restart', async (t) => {
  const { f, brand, id, args } = await setup(t)
  let posts = 0
  globalThis.fetch = async () => {
    posts++
    throw Error('disconnected')
  }
  await assert.rejects(f.call('video.generate', args), /canceled/)
  assert.equal(posts, 0)
  f.ports.approve = async (a) => {
    assert.equal(a.purpose, 'video-take')
    const prompt = formatApprovalPrompt(a, 'en')
    assert.match(prompt.note!, /price is unknown/)
    assert.match(prompt.preview!, /Close-up/)
    assert.doesNotMatch(JSON.stringify(prompt), /Private|Local only|fixture-token/)
    return true
  }
  assert.equal((await f.call('video.generate', args)).status, 'unknown')
  f.restart()
  const [job] = await f.call('video.tasks', { brand, id })
  assert.equal(job.status, 'unknown')
  await assert.rejects(f.call('video.generate', args), /duplicate/)
  assert.equal(posts, 1)
})
const tools = videoTools()
test(
  'generation resumes read-only, rejects a mismatched task, untrusted URL and malformed media, then imports once',
  { skip: !tools },
  async (t) => {
    const { f, brand, id, args } = await setup(t)
    const target = seedanceRegions.beijing
    const remote = 'cgt-fixture'
    const base = 'https://' + target.host + '/api/v3/contents/generations/tasks'
    const url =
      'https://ark-content-generation-cn-beijing.tos-cn-beijing.volces.com/test.mp4?sig=fixture'
    let mode = 'running',
      posts = 0,
      downloads = 0
    f.ports.approve = async () => true
    const clip = execFileSync(tools!.encoder, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=green:s=144x256:r=24',
      '-t',
      '4',
      '-c:v',
      'libx264',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      '-'
    ])
    globalThis.fetch = async (raw, init) => {
      const uri = String(raw)
      assert.equal(init?.redirect, 'error')
      if (uri === url) {
        downloads++
        assert(!init?.headers)
        return new Response(mode === 'malformed' ? 'bad' : new Uint8Array(clip))
      }
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer fixture-token')
      if (init?.method === 'POST') {
        posts++
        assert.equal(uri, base)
        assert.deepEqual(JSON.parse(String(init.body)), {
          model: target.model,
          content: [{ type: 'text', text: 'Close-up of the tide' }],
          duration: 4,
          ratio: '9:16',
          resolution: '720p',
          generate_audio: true,
          watermark: true
        })
        return Response.json({ id: remote })
      }
      assert.equal(uri, base + '/' + remote)
      return Response.json({
        id: mode === 'mismatch' ? 'other' : remote,
        model: target.model,
        status: mode === 'running' ? 'running' : 'succeeded',
        content: { video_url: mode === 'badhost' ? 'https://example.org/clip' : url }
      })
    }
    const job = await f.call('video.generate', args)
    f.restart()
    const check = () => f.call('video.check', { brand, id: job.id })
    assert.equal((await check()).status, 'running')
    for (mode of ['mismatch', 'badhost', 'malformed']) await assert.rejects(check(), /video-response/)
    assert.equal((await f.call('assets.list', { brand })).length, 0)
    mode = 'ready'
    const result = await check()
    assert.equal(result.status, 'saved')
    assert.deepEqual(Buffer.from(await f.call('media.read', { brand, id: result.asset! })), clip)
    assert.equal((await f.call('assets.list', { brand }))[0].mime, 'video/mp4')
    await assert.rejects(check(), /stale/)
    assert.equal(posts, 1)
    assert.equal(downloads, 2)
    assert(!JSON.stringify(await f.call('video.tasks', { brand, id })).includes('sig='))
  }
)

test('video key replacement rolls back the staged vault entry on a failed commit', async (t) => {
  const { f, input } = await setup(t)
  f.app.state.db.exec(
    "CREATE TRIGGER fail_key BEFORE UPDATE ON video_connections BEGIN SELECT RAISE(ABORT,'test');END"
  )
  await assert.rejects(f.call('video.key', { ...input, revision: 1, key: 'replacement' }), /storage/)
  assert.deepEqual([...f.keys.values()], [input.key])
})
