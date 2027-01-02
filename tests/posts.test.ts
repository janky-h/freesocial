import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { fixture } from './support'

test('Posts retains older discoveries, isolates bindings, and only shows observed content', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Articles' })).active
  const db = f.app.state.db
  const url = 'https://www.douyin.com/video/123456'
  const older = 'https://www.douyin.com/video/123457'
  const feed = 'https://creator.douyin.com/creator-micro/content/manage'
  async function add(label: string) {
    const { id } = await f.call('account.add', { brand, platform: 'douyin', label })
    await f.call('account.bindBrowser', { brand, id, instance: 'desktop' })
    return id
  }
  const first = await add('North')
  const second = await add('South')
  function watch(account: string, kind: string, link: string) {
    const id = randomUUID()
    db.prepare(
      "INSERT INTO watches(id,brand,kind,url,account,binding,engine,identity) VALUES(?,?,?,?,?,'binding','agent','model')"
    ).run(id, brand, kind, link, account)
    return { id, link }
  }
  function save(
    w: ReturnType<typeof watch>,
    at: number,
    items: unknown[],
    metrics: object = {},
    instance = 'desktop',
    workId = ''
  ) {
    const sample = randomUUID()
    db.prepare(
      `INSERT INTO samples(id,watch,at,source,url,revision,instance,engine,metrics,items,partial)
      VALUES(?,?,?,'dsphere-agent',?,'r',?,'agent',?,?,0)`
    ).run(sample, w.id, at, w.link, instance, JSON.stringify(metrics), JSON.stringify(items))
    db.prepare('UPDATE watch_days SET work_id=? WHERE sample=?').run(workId, sample)
  }
  const discovery = watch(first, 'account', feed)
  save(discovery, 1, [
    { url: '/video/123457', topic: 'An earlier post', volume: '0' },
    { topic: 'Title only', volume: '5' },
    { url: 'https://example.org/not-a-post', topic: 'Unrelated' }
  ])
  for (let i = 2; i <= 35; i++) save(discovery, i, [{ url, topic: 'Updated ' + i, volume: '8' }])
  save(discovery, 36, [{ url, topic: 'Other browser' }], {}, 'different')
  save(discovery, 37, [{ url, topic: 'Wrong Work binding' }], {}, 'desktop', 'other')
  save(watch(second, 'account', feed), 38, [{ url, topic: 'Second account', volume: '1.5万' }])
  const post = watch(first, 'post', url)
  save(post, 39, [], { likes: 9, views: 500 })
  save(post, 40, [], { likes: 0, comments: 2, _display: { views: '1.2K' } })
  watch(first, 'post', 'https://www.douyin.com/video/123458')
  save(watch(first, 'trend', 'https://www.douyin.com/hot'), 41, [{ url: older, topic: 'Trend' }])
  f.restart()
  const rows = await f.call('social.posts', { brand })
  assert.equal(rows.length, 4)
  assert.equal(rows.find((p) => p.title === 'Title only')?.url, '')
  const latest = rows.find((p) => p.account === first && p.url === url)!
  assert.equal(latest.title, 'Updated 35')
  assert.equal(latest.observedAt, 40)
  assert.deepEqual(latest.metrics, { likes: 0, views: '1.2K', comments: 2 })
  assert.equal(rows.find((p) => p.url === older)?.listingLikes, '0')
  assert.equal(rows.find((p) => p.account === second)?.listingLikes, '1.5万')
  await f.call('account.bindBrowser', { brand, id: first, instance: 'another' })
  assert.deepEqual(
    (await f.call('social.posts', { brand })).map((p) => p.account),
    [second]
  )
  const other = (await f.call('workspace.create', { name: 'Other' })).active
  assert.deepEqual(await f.call('social.posts', { brand: other }), [])
  await assert.rejects(f.call('social.posts', { brand }), /forbidden/)
})
