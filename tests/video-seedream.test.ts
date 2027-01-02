import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { setup } from './video-provider-fixture'
import { formatApprovalPrompt } from '../src/main/confirm'
import { referenceSizes, seedanceRegions, type FrameShape } from '../src/shared/video'

async function prepared(t: TestContext, shape: FrameShape = '9:16') {
  const base = await setup(t)
  const { f, brand, id } = base
  const { cut } = (await f.call('video.list', { brand })).projects[0]
  const size = referenceSizes[shape]
  const [width, height] = size.split('x').map(Number)
  const bytes = await sharp({ create: { width, height, channels: 3, background: '#ab6436' } })
    .toFormat(shape === '9:16' ? 'jpeg' : 'png')
    .toBuffer()
  f.ports.decodeImage = (value) => {
    assert.deepEqual(value, bytes)
    return { width, height }
  }
  const result = { size, b64_json: bytes.toString('base64') }
  const project = { brand, id }
  const reply = { model: seedanceRegions.beijing.imageModel, data: [result] }
  globalThis.fetch = async () => Response.json(reply)
  f.ports.approve = async () => true
  return { ...base, cut: { ...cut, shape }, project, bytes, result, reply }
}

for (const region of ['beijing', 'singapore'] as const) {
  test('approved still saves and reopens as an ordered video reference in ' + region, async (t) => {
    const shape = region === 'beijing' ? '9:16' : '16:9'
    const { f, brand, args, input, bytes, cut, project, result } = await prepared(t, shape)
    if (region === 'singapore') {
      await f.call('video.key', { ...input, revision: 1, region })
      args.configRevision = 2
    }
    const target = seedanceRegions[region]
    const model = target.imageModel
    const prompt = '晨光 **coast** ' + 'a'.repeat(650)
    const shot = cut.shots[0]
    await f.call('video.save', {
      ...project,
      revision: 1,
      cut: { ...cut, shots: [shot, { ...shot, imagePrompt: prompt }] }
    })
    args.shot = 1
    args.revision = 2
    let requests = 0
    f.ports.approve = async (a) => {
      assert.equal(a.purpose, 'video-image')
      const review = formatApprovalPrompt(a, 'en')
      assert.match(review.title, /one paid reference/)
      assert(review.preview?.startsWith(prompt))
      assert.match(formatApprovalPrompt(a, 'zh-CN').title, /付费参考图/)
      assert.equal(review.details?.[0].provider, 'seedream')
      assert.equal(review.details?.[1].value, target.host)
      assert.doesNotMatch(JSON.stringify(review), /Local only|Private|fixture-token|Close-up/)
      return true
    }
    globalThis.fetch = async (url, init) => {
      requests++
      assert.equal(String(url), 'https://' + target.host + '/api/v3/images/generations')
      assert.equal(init?.method, 'POST')
      assert.equal(init?.redirect, 'error')
      assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer fixture-token')
      assert.deepEqual(JSON.parse(String(init.body)), {
        model,
        prompt,
        size: result.size,
        stream: false,
        watermark: true,
        sequential_image_generation: 'disabled',
        response_format: 'b64_json'
      })
      return Response.json({ model, data: [result] })
    }
    const { asset, name, saved } = await f.call('video.generateImage', args)
    assert.equal(requests, 1)
    assert.equal(saved?.revision, 3)
    assert.equal(saved?.cut.shots[0].references, undefined)
    f.restart()
    const reopened = (await f.call('video.list', { brand })).projects[0].cut.shots[1]
    assert.equal(reopened.imagePrompt, prompt)
    assert.equal(reopened.direction, shot.direction)
    assert.deepEqual(reopened.references, [asset])
    assert(bytes.equals(await f.call('media.read', { brand, id: asset })))
    assert.equal((await f.call('workspace.list', {})).media.find((m) => m.id === asset)?.name, name)
    assert.equal(
      f.app.state.db.prepare('SELECT aspect_ratio FROM asset_metadata WHERE asset_id=?').get(asset)
        ?.aspect_ratio,
      shape
    )
    assert.equal(await f.call('video.imagePending', project), null)
    await assert.rejects(f.call('assets.delete', { brand, id: asset }), /stale/)
    f.ports.approve = async (a) => a.purpose === 'video-take' && a.images?.[0].id === asset
    globalThis.fetch = async (_, init) => {
      const { content } = JSON.parse(String(init?.body))
      assert.equal(content[0].text, shot.direction)
      assert.equal(content[1].image_url.url.split(',')[1], result.b64_json)
      return Response.json({ id: 'take-1' })
    }
    assert.equal((await f.call('video.generate', { ...args, revision: 3 })).status, 'queued')
  })
}

test('decline, stale configuration, missing shot and foreign brand never reach the vault or network', async (t) => {
  const { f, args, input, project } = await prepared(t)
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    throw Error()
  }
  f.ports.readSecret = () => {
    calls++
    throw Error()
  }
  await assert.rejects(f.call('video.generateImage', { ...args, brand: randomUUID() }), /forbidden/)
  await assert.rejects(f.call('video.generateImage', { ...args, shot: 1 }), /invalid/)
  f.ports.approve = async () => false
  await assert.rejects(f.call('video.generateImage', args), /canceled/)
  f.ports.approve = async () => {
    await f.call('video.key', { ...input, revision: 1, region: 'singapore' })
    return true
  }
  await assert.rejects(f.call('video.generateImage', args), /stale/)
  assert.equal(await f.call('video.imagePending', project), null)
  assert.equal(calls, 0)
})

test('frame pairs remain intact and a concurrent edit leaves the paid result in Assets only', async (t) => {
  const { f, brand, args, project, cut, reply } = await prepared(t, '1:1')
  await f.call('video.save', { ...project, cut, revision: 1 })
  const generate = (revision: number) => f.call('video.generateImage', { ...args, revision })
  const first = await generate(2)
  const pairCut = first.saved!.cut
  pairCut.shots[0].referenceMode = 'frames'
  await f.call('video.save', { ...project, cut: pairCut, revision: 3 })
  const second = await generate(4)
  const next = second.saved!.cut
  assert.equal(next.shots[0].referenceMode, 'frames')
  assert.deepEqual(next.shots[0].references, [first.asset, second.asset])
  assert.equal((await generate(5)).saved, null)
  await f.call('video.save', { ...project, cut, revision: 5 })
  globalThis.fetch = async () => {
    await f.call('video.save', { ...project, cut: { ...cut, shots: [] }, revision: 6 })
    return Response.json(reply)
  }
  assert.equal((await generate(6)).saved, null)
  assert.equal((await f.call('workspace.list', {})).media.length, 4)
  assert.deepEqual((await f.call('video.list', { brand })).projects[0].cut.shots, [])
})

test('cancellation after dispatch blocks replay across restart until the user checks provider records', async (t) => {
  const { f, args, project } = await prepared(t)
  let count = 0
  globalThis.fetch = async (_, init) => {
    count++
    const p = await f.call('video.imagePending', project)
    assert(p?.running)
    await assert.rejects(
      f.call('video.imageReviewed', { ...project, request: p.request, checked: true }),
      /duplicate/
    )
    f.app.cancel()
    init?.signal?.throwIfAborted()
    throw Error()
  }
  await assert.rejects(f.call('video.generateImage', args), /image-uncertain/)
  f.restart()
  const p = await f.call('video.imagePending', project)
  assert(p && !p.running)
  await assert.rejects(f.call('video.generateImage', args), /duplicate/)
  assert.equal(count, 1)
  await assert.rejects(
    f.call('video.imageReviewed', { ...project, request: randomUUID(), checked: true }),
    /stale/
  )
  await f.call('video.imageReviewed', { ...project, request: p.request, checked: true })
  globalThis.fetch = async () => new Response('denied', { status: 403 })
  await assert.rejects(f.call('video.generateImage', args), /video-access/)
  assert.equal(await f.call('video.imagePending', project), null)
})

test('invalid, missing or undecodable images and failed writes cannot partially change the library or project', async (t) => {
  const { f, args, brand, project, result, reply } = await prepared(t)
  async function rejected(raw: unknown) {
    globalThis.fetch = async () => Response.json(raw)
    await assert.rejects(f.call('video.generateImage', args), /image-uncertain/)
    const pending = await f.call('video.imagePending', project)
    assert(pending)
    await f.call('video.imageReviewed', { ...project, request: pending.request, checked: true })
    assert.equal((await f.call('workspace.list', {})).media.length, 0)
    assert.equal((await f.call('video.list', { brand })).projects[0].revision, 1)
  }
  await rejected({ ...reply, model: 'wrong' })
  await rejected({ ...reply, data: [result, result] })
  await rejected({ ...reply, data: [{ url: 'https://example.invalid/image' }] })
  await rejected({ ...reply, data: [{ b64_json: '!!!!' }] })
  await rejected({ ...reply, data: [{ ...result, size: '1x1' }] })
  const decode = f.ports.decodeImage
  f.ports.decodeImage = () => ({ width: 0, height: 0 })
  await rejected(reply)
  f.ports.decodeImage = decode
  f.app.state.db.exec(
    "CREATE TRIGGER fail_write BEFORE INSERT ON video_sources BEGIN SELECT RAISE(ABORT, 'fixture'); END;"
  )
  await rejected(reply)
})
