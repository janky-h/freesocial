import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'
test('a source string never authorizes an observation, legacy rows remain isolated', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Pilot' })).active
  const { id } = await f.call('analytics.addBenchmark', { brand, platform: 'douyin', label: 'Studio' })
  const result = await f.app.dispatch({
    op: 'analytics.recordBenchmarkPost',
    v: 1,
    data: { brand, benchmarkId: id, title: 'Example', source: 'dsphere-agent', metrics: { views: 9 } }
  })
  assert.equal(result.ok, false)
  const db = f.app.state.db
  assert.equal(db.prepare('SELECT COUNT(*) n FROM benchmark_posts').get()?.n, 0)
  db.prepare(
    "INSERT INTO benchmark_posts(id,brand,benchmark_id,title,observed_at,source) VALUES('old',?,?,'Old',1,'dsphere-agent')"
  ).run(brand, id)
  const list = await f.call('analytics.benchmarks', { brand })
  assert.deepEqual(list.posts, [])
  assert.equal(db.prepare('SELECT COUNT(*) n FROM benchmark_posts').get()?.n, 1)
})
