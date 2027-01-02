import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { setup } from './video-provider-fixture'
import { formatApprovalPrompt } from '../src/main/confirm'
import type { Approval } from '../src/features/social/ports'
import { maxCharacterReferences, maxImageBytes } from '../src/shared/video'

async function fixture(t: TestContext) {
  const base = await setup(t)
  const { f, brand, id } = base
  const project = { brand, id }
  const { cut } = (await f.call('video.list', { brand })).projects[0]
  const add = async (format: 'png' | 'webp' | 'jpeg', width = 256, height = 256) => {
    const bytes = await sharp({ create: { width, height, channels: 3, background: '#458ab9' } })
      .toFormat(format)
      .toBuffer()
    const id = randomUUID()
    f.app.state.db
      .prepare('INSERT INTO assets VALUES(?,?,?,?,?)')
      .run(id, brand, 'ref.' + format, 'image/' + format, bytes)
    return { id, bytes, url: 'data:image/' + format + ';base64,' + bytes.toString('base64') }
  }
  const face = await add('webp')
  const costume = await add('png', 220, 500)
  const frame = await add('jpeg', 480, 480)
  const output = await sharp({
    create: { width: 1600, height: 2848, channels: 3, background: '#365789' }
  })
    .jpeg()
    .toBuffer()
  f.ports.decodeImage = () => ({ width: 1600, height: 2848 })
  const reviews: Approval[] = []
  f.ports.approve = async (a) => {
    reviews.push(a)
    return true
  }
  const requests: {
    image?: string | string[]
    prompt: string
    content?: { image_url?: { url: string } }[]
  }[] = []
  const provider: typeof fetch = async (url, options) => {
    const body = JSON.parse(String(options?.body))
    requests.push(body)
    return String(url).endsWith('/images/generations')
      ? Response.json({ model: body.model, data: [{ b64_json: output.toString('base64') }] })
      : Response.json({ id: 'task-' + requests.length })
  }
  globalThis.fetch = provider
  cut.shots = [
    { ...cut.shots[0], references: [frame.id], referenceMode: 'frames' },
    { ...cut.shots[0], imagePrompt: '港口的清晨' }
  ]
  const save = (characterReferences?: string[], revision = 1) =>
    f.call('video.save', { ...project, revision, cut: { ...cut, characterReferences } })
  const batch = { ...project, stage: 'start' as const, configRevision: 1, token: null, revision: 2 }
  return {
    ...base,
    add,
    project,
    cut,
    face,
    costume,
    frame,
    save,
    provider,
    requests,
    reviews,
    batch,
    output
  }
}

test('character order survives a storyboard replacement and restart, protects sources and clears without touching shot references', async (t) => {
  const { f, brand, project, face, costume, save, frame } = await fixture(t)
  const ids = [costume.id, face.id]
  const { cut } = await save(ids)
  await f.call('video.save', { ...project, revision: 2, cut: { ...cut, shots: cut.shots.reverse() } })
  f.restart()
  const saved = (await f.call('video.list', { brand })).projects[0]
  assert.deepEqual(saved.cut.characterReferences, ids)
  assert.deepEqual(saved.cut.shots[1].references, [frame.id])
  await assert.rejects(f.call('assets.delete', { brand, id: face.id }), /stale/)
  const cleared = await save(undefined, 3)
  assert.equal(cleared.cut.characterReferences, undefined)
  await f.call('assets.delete', { brand, id: face.id })
  await assert.rejects(f.call('assets.delete', { brand, id: frame.id }), /stale/)
})

test('single character upload uses only the reviewed original, prompts stay independent of UI locale and video uses its own frames', async (t) => {
  const { f, args, input, face, frame, save, reviews, requests, output } = await fixture(t)
  await f.call('video.key', { ...input, region: 'singapore', revision: 1 })
  await save([face.id])
  const options = { ...args, revision: 2, configRevision: 2 }
  await f.call('workspace.language', { locale: 'zh-CN' })
  const result = await f.call('video.generateImage', options)
  assert.equal(requests[0].image, face.url)
  assert.match(requests[0].prompt, /Close-up of the tide[\s\S]+character identity/)
  assert.equal(result.saved?.cut.shots[0].imagePrompt, undefined)
  assert.deepEqual(result.saved?.cut.characterReferences, [face.id])
  const review = formatApprovalPrompt(reviews[0], 'zh-CN')
  assert.match(review.message!, /上传.*角色原图/)
  assert(review.preview?.startsWith(requests[0].prompt))
  assert.deepEqual(
    review.details?.filter((d) => d.imageId).map((d) => d.imageId),
    [face.id]
  )
  assert.doesNotMatch(JSON.stringify(review), /data:image|fixture-token|digest|Local only/)
  await f.call('video.generate', { ...options, revision: 3 })
  assert.deepEqual(
    requests[1].content!.slice(1).map((i) => i.image_url?.url),
    [frame.url, 'data:image/jpeg;base64,' + output.toString('base64')]
  )
})

test('review shared originals once for a batch and reuse them in order through restart and resume, isolated from clip inputs', async (t) => {
  const { f, batch, save, face, costume, reviews, requests, provider, project } = await fixture(t)
  await save([costume.id, face.id])
  globalThis.fetch = async (...args) =>
    requests.length === 1 ? new Response('', { status: 429 }) : provider(...args)
  await assert.rejects(f.call('video.batch', batch), /video-access/)
  const state = () => f.call('video.batchStatus', project)
  const partial = await state()
  f.restart()
  globalThis.fetch = provider
  await f.call('video.batch', {
    ...batch,
    stage: 'images',
    revision: partial.revision,
    token: partial.token
  })
  const complete = await state()
  assert.deepEqual(
    requests.map((r) => r.image),
    [
      [costume.url, face.url],
      [costume.url, face.url]
    ]
  )
  assert.match(requests[1].prompt, /港口的清晨[\s\S]*面部特征/)
  for (const a of reviews) {
    const review = formatApprovalPrompt(a, 'en')
    assert.match(review.message!, /Each image request uploads/)
    assert.deepEqual(
      review.details?.filter((d) => d.imageId).map((d) => d.imageId),
      [costume.id, face.id]
    )
    assert(a.batch?.every((shot) => !shot.image))
  }
  await f.call('video.batch', {
    ...batch,
    stage: 'clips',
    revision: complete.revision,
    token: complete.token
  })
  const clipReview = formatApprovalPrompt(reviews[2], 'en')
  assert.deepEqual(
    clipReview.details?.filter((d) => d.imageId).map((d) => d.imageId),
    complete.rows.map((r) => r.image)
  )
  assert(!JSON.stringify(requests.slice(2)).includes(face.url))
  assert(!JSON.stringify(requests.slice(2)).includes(costume.url))
})

test('denial or changes to approved originals block all later uploads, including within a batch', async (t) => {
  const { f, save, face, costume, batch, provider, requests, project, args } = await fixture(t)
  await save([face.id])
  const swap = () =>
    f.app.state.db.prepare('UPDATE assets SET bytes=? WHERE id=?').run(costume.bytes, face.id)
  f.ports.approve = async () => false
  await assert.rejects(f.call('video.batch', batch), /canceled/)
  f.ports.approve = async () => {
    swap()
    return true
  }
  await assert.rejects(f.call('video.generateImage', { ...args, revision: 2 }), /stale/)
  assert.equal(requests.length, 0)
  f.app.state.db.prepare('UPDATE assets SET bytes=? WHERE id=?').run(face.bytes, face.id)
  f.ports.approve = async () => true
  globalThis.fetch = async (...args) => {
    const reply = await provider(...args)
    swap()
    return reply
  }
  await assert.rejects(f.call('video.batch', batch), /stale/)
  assert.equal(requests.length, 1)
  assert.deepEqual(
    (await f.call('video.batchStatus', project)).rows.map((r) => !!r.image),
    [true, false]
  )
  assert.equal(await f.call('video.imagePending', project), null)
})

test('invalid selection, foreign assets, bad dimensions and oversized originals never reach approval', async (t) => {
  const { f, face, save, add, args, reviews, requests, brand } = await fixture(t)
  await assert.rejects(save([face.id, face.id]), /invalid/)
  await assert.rejects(
    save(Array.from({ length: maxCharacterReferences + 1 }, () => randomUUID())),
    /invalid/
  )
  const other = (await f.call('workspace.create', { name: 'Other' })).active
  const foreign = randomUUID()
  f.app.state.db
    .prepare('INSERT INTO assets VALUES(?,?,?,?,?)')
    .run(foreign, other, 'other.webp', 'image/webp', face.bytes)
  await f.call('workspace.select', { id: brand })
  await assert.rejects(save([foreign]), /forbidden/)
  const tiny = await add('png', 14, 100)
  await save([tiny.id])
  await assert.rejects(f.call('video.generateImage', { ...args, revision: 2 }), /character-image/)
  f.app.state.db.prepare('UPDATE assets SET bytes=zeroblob(?) WHERE id=?').run(maxImageBytes, tiny.id)
  await assert.rejects(f.call('video.generateImage', { ...args, revision: 2 }), /video-image-size/)
  assert.equal(requests.length, 0)
  assert.equal(reviews.length, 0)
})
