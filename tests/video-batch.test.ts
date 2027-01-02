import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { setup } from './video-provider-fixture'
import { formatApprovalPrompt } from '../src/main/confirm'
import type { Approval } from '../src/features/social/ports'
import { seedanceRegions } from '../src/shared/video'

async function fixture(t: TestContext) {
  const base = await setup(t)
  const { f, brand, id } = base
  const project = { brand, id }
  const { cut } = (await f.call('video.list', { brand })).projects[0]
  const originals = await Promise.all(
    ['red', 'blue', 'green'].map((background) =>
      sharp({ create: { background, width: 1600, height: 2848, channels: 3 } })
        .jpeg()
        .toBuffer()
    )
  )
  f.ports.decodeImage = () => ({ width: 1600, height: 2848 })
  const other = randomUUID()
  f.app.state.db
    .prepare('INSERT INTO assets VALUES(?,?,?,?,?)')
    .run(other, brand, 'original.jpg', 'image/jpeg', originals[2])
  cut.shots = originals.map((_, i) => ({
    ...cut.shots[0],
    direction: 'move ' + i,
    imagePrompt: 'scene ' + i,
    durationMs: 3200 + i * 1000,
    ...(i === 0 ? { references: [other] } : {})
  }))
  await f.call('video.save', { ...project, revision: 1, cut })
  const approvals: Approval[] = []
  const calls: string[] = []
  const uploads: unknown[] = []
  f.ports.approve = async (a) => {
    approvals.push(a)
    return true
  }
  const provider: typeof fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body))
    if (String(url).endsWith('/images/generations')) {
      calls.push(body.prompt)
      const i = Number(body.prompt.slice(-1))
      return Response.json({ model: body.model, data: [{ b64_json: originals[i].toString('base64') }] })
    }
    calls.push(body.content[0].text)
    uploads.push(body.content)
    return Response.json({ id: 'video-' + uploads.length })
  }
  globalThis.fetch = provider
  const status = () => f.call('video.batchStatus', project)
  const start = { ...project, revision: 2, configRevision: 1, stage: 'start' as const, token: null }
  const resume = async (stage: 'images' | 'clips') => {
    const { revision, token } = await status()
    return f.call('video.batch', { ...start, stage, revision, token })
  }
  return {
    ...base,
    start,
    cut,
    project,
    originals,
    other,
    provider,
    uploads,
    approvals,
    calls,
    status,
    resume
  }
}

test('one exact review per stage, matching originals, existing references preserved, no replay after restart', async (t) => {
  const { f, brand, start, resume, status, originals, uploads, approvals, calls, other } =
    await fixture(t)
  await assert.rejects(resume('clips'), /invalid|stale/)
  await f.call('video.batch', start)
  const stage = await status()
  assert.deepEqual(calls, ['scene 0', 'scene 1', 'scene 2'])
  assert.equal(stage.revision, 5)
  assert.equal(approvals.length, 1)
  assert.equal(approvals[0].purpose, 'video-batch')
  assert.match(formatApprovalPrompt(approvals[0], 'en').title, /3 paid images/)
  assert.doesNotMatch(JSON.stringify(approvals[0]), /move |Private|Local only|fixture-token/)
  const { cut } = (await f.call('video.list', { brand })).projects[0]
  assert.deepEqual(cut.shots[0].references, [other, stage.rows[0].image])
  f.restart()
  assert.deepEqual(await status(), stage)
  await resume('clips')
  assert.equal(approvals.length, 2)
  const review = formatApprovalPrompt(approvals[1], 'zh-CN')
  assert.match(review.title, /3 个付费片段/)
  assert.deepEqual(
    review.details?.filter((d) => d.imageId).map((d) => d.imageId),
    stage.rows.map((r) => r.image)
  )
  assert.deepEqual(
    uploads,
    originals.map((b, i) => [
      { type: 'text', text: 'move ' + i },
      {
        type: 'image_url',
        role: 'reference_image',
        image_url: { url: 'data:image/jpeg;base64,' + b.toString('base64') }
      }
    ])
  )
  assert.deepEqual(
    (await status()).rows.map((r) => r.job?.status),
    ['queued', 'queued', 'queued']
  )
  await assert.rejects(resume('clips'), /duplicate/)
  await assert.rejects(
    f.call('video.batch', { ...start, stage: 'clips', revision: stage.revision, token: stage.token }),
    /stale/
  )
  assert.equal(calls.length, 6)
})

test('partial image failure and rejected clip resume only the missing work after fresh review', async (t) => {
  const { f, start, resume, status, provider, calls, approvals } = await fixture(t)
  const failSecond = () => {
    let n = 0
    globalThis.fetch = async (...args) =>
      ++n === 2 ? new Response('', { status: 429 }) : provider(...args)
  }
  failSecond()
  await assert.rejects(f.call('video.batch', start), /video-access/)
  assert.deepEqual(
    (await status()).rows.map((r) => !!r.image),
    [true, false, false]
  )
  await assert.rejects(resume('clips'), /video-image/)
  f.restart()
  globalThis.fetch = provider
  await resume('images')
  assert.deepEqual(
    approvals.at(-1)?.batch?.map((r) => r.shot),
    [1, 2]
  )
  failSecond()
  await assert.rejects(resume('clips'), /video-access/)
  assert.deepEqual(
    (await status()).rows.map((r) => r.job?.status),
    ['queued', 'failed', undefined]
  )
  f.restart()
  globalThis.fetch = provider
  await resume('clips')
  assert.deepEqual(
    approvals.at(-1)?.batch?.map((r) => r.shot),
    [1, 2]
  )
  assert.deepEqual(calls, ['scene 0', 'scene 1', 'scene 2', 'move 0', 'move 1', 'move 2'])
})

test('ambiguous image and clip submissions stop the batch and block replay', async (t) => {
  const { f, start, project, resume, status, provider } = await fixture(t)
  let posts = 0
  globalThis.fetch = async (...args) => {
    if (++posts === 2) throw Error()
    return provider(...args)
  }
  await assert.rejects(f.call('video.batch', start), /image-uncertain/)
  f.restart()
  await assert.rejects(resume('images'), /image-uncertain/)
  assert.equal(posts, 2)
  const p = (await status()).pending!
  await f.call('video.imageReviewed', { ...project, request: p.request, checked: true })
  await resume('images')
  globalThis.fetch = async () => {
    posts++
    throw Error()
  }
  await resume('clips')
  f.restart()
  assert.deepEqual(
    (await status()).rows.map((r) => r.job?.status),
    ['unknown', undefined, undefined]
  )
  await assert.rejects(resume('clips'), /duplicate/)
  assert.equal(posts, 5)
})

test('denial, cancellation, concurrent batch, wrong workspace and reordering cannot spend', async (t) => {
  const { f, start, project, cut, status, calls } = await fixture(t)
  await assert.rejects(f.call('video.batch', { ...start, brand: randomUUID() }), /forbidden/)
  f.ports.approve = async () => {
    await assert.rejects(f.call('video.batch', start), /duplicate/)
    return false
  }
  await assert.rejects(f.call('video.batch', start), /canceled/)
  f.ports.approve = async () => {
    f.app.cancel()
    return true
  }
  await assert.rejects(f.call('video.batch', start), /canceled/)
  f.ports.approve = async () => {
    await f.call('video.save', { ...project, revision: 2, cut: { ...cut, shots: cut.shots.reverse() } })
    return true
  }
  await assert.rejects(f.call('video.batch', start), /stale/)
  assert.equal((await status()).token, null)
  assert.equal(calls.length, 0)
})

test('preflight rejects an invalid final shot and clips recheck approved bytes before sending', async (t) => {
  const { f, start, project, cut, approvals, resume, status, calls, originals } = await fixture(t)
  const invalid = { ...cut, shots: cut.shots.map((s, i) => (i === 2 ? { ...s, durationMs: 16000 } : s)) }
  await f.call('video.save', { ...project, revision: 2, cut: invalid })
  await assert.rejects(f.call('video.batch', { ...start, revision: 3 }), /invalid/)
  assert.equal(approvals.length, 0)
  await f.call('video.save', { ...project, revision: 3, cut })
  await f.call('video.batch', { ...start, revision: 4 })
  f.ports.approve = async (a) => {
    assert.equal(a.model?.model, seedanceRegions.beijing.model)
    const id = (await status()).rows[0].image!
    f.app.state.db.prepare('UPDATE assets SET bytes=? WHERE id=?').run(originals[1], id)
    return true
  }
  await assert.rejects(resume('clips'), /stale/)
  assert.equal(calls.length, 3)
})

test('rotating the key between images stops later submissions and retains the first result', async (t) => {
  const { f, start, status, provider, calls, input, resume } = await fixture(t)
  globalThis.fetch = async (...args) => {
    const response = await provider(...args)
    await f.call('video.key', { ...input, revision: 1, key: 'replacement' })
    return response
  }
  await assert.rejects(f.call('video.batch', start), /stale/)
  const partial = await status()
  assert.deepEqual(
    partial.rows.map((row) => !!row.image),
    [true, false, false]
  )
  assert.deepEqual(calls, ['scene 0'])
  await assert.rejects(resume('images'), /stale/)
  globalThis.fetch = provider
  await f.call('video.batch', {
    ...start,
    stage: 'images',
    configRevision: 2,
    token: partial.token,
    revision: partial.revision
  })
  assert.deepEqual(calls, ['scene 0', 'scene 1', 'scene 2'])
})

test('a full storyboard reviews all 20 shots and never includes captions or extra references in clip requests', async (t) => {
  const { f, cut, project, start, provider, approvals, resume, uploads } = await fixture(t)
  cut.shots = Array.from({ length: 20 }, (_, i) => ({
    ...cut.shots[0],
    direction: 'pan ' + i,
    imagePrompt: 'scene ' + (i % 3)
  }))
  await f.call('video.save', { ...project, revision: 2, cut })
  await f.call('video.batch', { ...start, revision: 3 })
  globalThis.fetch = provider
  await resume('clips')
  assert.deepEqual(
    approvals.map((a) => a.batch?.length),
    [20, 20]
  )
  assert.equal(new Set(approvals[1].batch?.map((b) => b.image?.id)).size, 20)
  assert.equal(uploads.length, 20)
  assert(uploads.every((u) => Array.isArray(u) && u.length === 2))
  assert.doesNotMatch(JSON.stringify(approvals), /Local only|Private|fixture-token/)
})
