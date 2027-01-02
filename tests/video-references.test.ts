import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { setup } from './video-provider-fixture'
import { formatApprovalPrompt } from '../src/main/confirm'
import { maxImageBytes, seedanceRegions, type ReferenceMode } from '../src/shared/video'

async function images(t: TestContext) {
  const base = await setup(t)
  const { f, brand } = base
  const [project] = (await f.call('video.list', { brand })).projects
  const { cut } = project
  const source = cut.shots[0]
  async function add(type: 'png' | 'jpeg' | 'webp', width = 560, height = 440) {
    const id = randomUUID()
    const bytes = await sharp({ create: { width, height, channels: 3, background: '#298654' } })
      .toFormat(type)
      .toBuffer()
    const name = '图-' + id.slice(0, 6) + '.' + type
    f.app.state.db
      .prepare('INSERT INTO assets VALUES(?,?,?,?,?)')
      .run(id, brand, name, 'image/' + type, bytes)
    return { id, name, bytes, url: 'data:image/' + type + ';base64,' + bytes.toString('base64') }
  }
  const first = await add('png'),
    second = await add('jpeg'),
    other = await add('webp')
  const save = (references: string[], referenceMode: ReferenceMode = 'reference', revision = 1) =>
    f.call('video.save', {
      brand,
      id: base.id,
      revision,
      cut: {
        ...cut,
        shots: [
          { ...source, references, referenceMode, takes: [other.id] },
          { ...source, references: [other.id] }
        ]
      }
    })
  return { ...base, add, first, second, other, save, args: { ...base.args, revision: 2 } }
}

test('per-shot selection protects sources, follows reordering, reopens and releases removed references', async (t) => {
  const { f, brand, first, second, other, save, id } = await images(t)
  const project = await save([second.id, first.id])
  await assert.rejects(f.call('assets.delete', { brand, id: first.id }), /stale/)
  const [a, b] = project.cut.shots
  await f.call('video.save', { brand, id, revision: 2, cut: { ...project.cut, shots: [b, a] } })
  f.restart()
  const [saved] = (await f.call('video.list', { brand })).projects
  assert.deepEqual(
    saved.cut.shots.map((s) => s.references),
    [[other.id], [second.id, first.id]]
  )
  assert.deepEqual(saved.cut.shots[1].takes, [other.id])
  await save([second.id], 'frames', 3)
  await f.call('assets.delete', { brand, id: first.id })
})

for (const mode of ['reference', 'frames'] as const) {
  test(
    'only approved ordered originals reach the regional task endpoint in ' + mode + ' mode',
    async (t) => {
      const { f, brand, first, second, other, save, args, id, input } = await images(t)
      const region = mode === 'frames' ? 'singapore' : 'beijing'
      if (region === 'singapore') {
        await f.call('video.key', { ...input, revision: 1, region, key: 'fixture-sg' })
        args.configRevision = 2
      }
      const target = seedanceRegions[region]
      const roles =
        mode === 'frames' ? ['first_frame', 'last_frame'] : ['reference_image', 'reference_image']
      await save([second.id, first.id], mode)
      let calls = 0
      let body: Record<string, unknown> = {}
      globalThis.fetch = async (url, init) => {
        calls++
        assert.equal(String(url), 'https://' + target.host + '/api/v3/contents/generations/tasks')
        assert.equal(init?.method, 'POST')
        assert.equal(init.redirect, 'error')
        body = JSON.parse(String(init.body))
        return Response.json({ id: 'cgt-images' })
      }
      await assert.rejects(f.call('video.generate', args), /canceled/)
      assert.equal(calls, 0)
      f.ports.approve = async (a) => {
        const prompt = formatApprovalPrompt(a, 'en')
        assert.deepEqual(
          a.images?.map((i) => i.role),
          roles
        )
        assert.deepEqual(
          prompt.details?.filter((d) => d.imageId).map((d) => d.imageId),
          [second.id, first.id]
        )
        assert.match(prompt.message!, /uploaded/)
        assert.match(formatApprovalPrompt(a, 'zh-CN').message!, /上传/)
        assert(!JSON.stringify(a).includes('base64'))
        return true
      }
      const job = await f.call('video.generate', args)
      assert.equal(job.status, 'queued')
      assert.equal(calls, 1)
      assert.deepEqual(body.content, [
        { type: 'text', text: 'Close-up of the tide' },
        { type: 'image_url', role: roles[0], image_url: { url: second.url } },
        { type: 'image_url', role: roles[1], image_url: { url: first.url } }
      ])
      assert(!JSON.stringify(body).includes(other.url))
      assert(!JSON.stringify(body).includes(first.name))
      await save([other.id], 'reference', 2)
      f.restart()
      const [history] = await f.call('video.tasks', { brand, id })
      assert.deepEqual(
        history.images.map((i) => i.name),
        [second.name, first.name]
      )
      assert(!JSON.stringify(history).includes('base64'))
    }
  )
}
test('invalid references never save or leave the workspace', async (t) => {
  const { f, brand, first, second, other, save } = await images(t)
  const video = await f.call('media.create', {
    brand,
    kind: 'webm',
    bytes: new Uint8Array([26, 69, 223, 163, 0, 0, 0, 0, 0])
  })
  await assert.rejects(save([video.id]), /video-image/)
  await assert.rejects(save([first.id, first.id]), /invalid/)
  await assert.rejects(save([first.id, second.id, other.id], 'frames'), /invalid/)
  await assert.rejects(save(Array.from({ length: 10 }, () => randomUUID())), /invalid/)
  const another = (await f.call('workspace.create', { name: 'Other' })).active
  const asset = await f.call('media.create', {
    brand: another,
    kind: 'png',
    bytes: new Uint8Array(first.bytes)
  })
  await f.call('workspace.select', { id: brand })
  await assert.rejects(save([asset.id]), /forbidden/)
  assert.equal((await f.call('video.list', { brand })).projects[0].revision, 1)
})
test('invalid dimensions, mismatched file types and oversized originals stop before approval', async (t) => {
  const { f, save, args, add, first } = await images(t)
  const tiny = await add('png', 299, 400)
  const wide = await add('jpeg', 900, 300)
  let revision = 1,
    approvals = 0
  f.ports.approve = async () => {
    approvals++
    return false
  }
  for (const image of [tiny, wide]) {
    await save([image.id], 'reference', revision)
    await assert.rejects(f.call('video.generate', { ...args, revision: ++revision }), /video-image/)
  }
  await save([first.id], 'frames', revision)
  f.app.state.db.prepare("UPDATE assets SET mime='image/jpeg' WHERE id=?").run(first.id)
  await assert.rejects(f.call('video.generate', { ...args, revision: ++revision }), /video-image/)
  f.app.state.db.prepare('UPDATE assets SET bytes=zeroblob(?) WHERE id=?').run(maxImageBytes, first.id)
  await assert.rejects(f.call('video.generate', { ...args, revision }), /video-image-size/)
  assert.equal(approvals, 0)
})
test('a changed source during approval cannot be sent or recorded as a paid task', async (t) => {
  const { f, brand, id, save, args, other, first } = await images(t)
  await save([other.id], 'frames')
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    throw Error('unexpected')
  }
  f.ports.approve = async (a) => {
    assert.equal(a.images?.[0].role, 'first_frame')
    f.app.state.db.prepare('UPDATE assets SET bytes=? WHERE id=?').run(first.bytes, other.id)
    return true
  }
  await assert.rejects(f.call('video.generate', args), /stale/)
  assert.equal(calls, 0)
  assert.deepEqual(await f.call('video.tasks', { brand, id }), [])
})
