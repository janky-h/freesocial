import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'

test('a new post reading is neither four elapsed windows nor its own peer', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Pilot' })).active
  const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'Harbor' })
  const db = f.app.state.db,
    url = 'https://www.douyin.com/video/123'
  db.prepare(
    "INSERT INTO watches(id,brand,kind,url,account,binding,engine,identity) VALUES('w',?,'post',?,?,'b','codex','i')"
  ).run(brand, url, id)
  db.prepare(
    `INSERT INTO samples VALUES('s','w',?,'dsphere-agent',?,'r','desk','codex','{"views":42}','[]',0)`
  ).run(Date.now(), url)
  const overview = await f.call('analytics.overview', { brand, days: 30 })
  assert.equal(overview.platformRollups[0].total, 42)
  assert.deepEqual(
    overview.velocity.map((x) => [x.postValue, x.medianValue]),
    Array.from({ length: 4 }, () => [null, null])
  )
})
