import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './support'

test('FS-002 Analytics separates platform metric definitions, preserves missing vs zero, isolates Benchmarks and exports bilingual SQLite reports', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Harbor' })).active
  const douyin = await f.call('account.add', { brand, platform: 'douyin', label: 'Harbor DY' })
  const weixin = await f.call('account.add', {
    brand,
    platform: 'weixin-official',
    label: 'Harbor WX'
  })

  const db = f.app.state.db
  const now = Date.now()
  const wDy = randomUUID()
  const wWx1 = randomUUID()
  const wWx2 = randomUUID()

  db.prepare(
    `INSERT INTO watches(id, brand, kind, url, account, binding, engine, identity, interval, due)
     VALUES (?,?,?,?,?,?,?,?,0,NULL),(?,?,?,?,?,?,?,?,0,NULL),(?,?,?,?,?,?,?,?,0,NULL)`
  ).run(
    wDy,
    brand,
    'post',
    'https://www.douyin.com/video/1001',
    douyin.id,
    'b1',
    'codex',
    'i1',
    wWx1,
    brand,
    'post',
    'https://mp.weixin.qq.com/s/post1',
    weixin.id,
    'b2',
    'codex',
    'i1',
    wWx2,
    brand,
    'post',
    'https://mp.weixin.qq.com/s/post2',
    weixin.id,
    'b2',
    'codex',
    'i1'
  )

  // Douyin: 2 samples (+2h and +24h) for Golden-Window velocity; Weixin: 1 post with 0 reads, 1 post with hidden/missing reads
  db.prepare(
    `INSERT INTO samples(id, watch, at, source, url, revision, instance, engine, metrics, items, partial)
     VALUES (?,?,'${now - 24 * 3600_000}','dsphere-agent',?,?,?,?,?,?,0),
            (?,?,'${now}','dsphere-agent',?,?,?,?,?,?,0),
            (?,?,'${now}','dsphere-agent',?,?,?,?,?,?,0),
            (?,?,'${now}','dsphere-agent',?,?,?,?,?,?,1)`
  ).run(
    randomUUID(),
    wDy,
    'https://www.douyin.com/video/1001',
    'r1',
    'desk',
    'codex',
    JSON.stringify({ views: 1200, likes: 80 }),
    '[]',
    randomUUID(),
    wDy,
    'https://www.douyin.com/video/1001',
    'r2',
    'desk',
    'codex',
    JSON.stringify({ views: 4800, likes: 210 }),
    '[]',
    randomUUID(),
    wWx1,
    'https://mp.weixin.qq.com/s/post1',
    'r1',
    'desk',
    'codex',
    JSON.stringify({ reads: 0 }),
    '[]',
    randomUUID(),
    wWx2,
    'https://mp.weixin.qq.com/s/post2',
    'r1',
    'desk',
    'codex',
    JSON.stringify({}),
    '[]'
  )

  const ov = await f.call('analytics.overview', { brand, days: 30 })
  const dyRollup = ov.platformRollups.find((r) => r.platform === 'douyin')!
  const wxRollup = ov.platformRollups.find((r) => r.platform === 'weixin-official')!
  assert.equal(dyRollup.metricKey, 'views')
  assert.equal(dyRollup.total, 4800)
  // Measured zero stays 0; missing post stays counted as missingPosts=1
  assert.equal(wxRollup.metricKey, 'reads')
  assert.equal(wxRollup.total, 0)
  assert.equal(wxRollup.sampledPosts, 1)
  assert.equal(wxRollup.missingPosts, 1)

  // Competitor Benchmark watchlist stays strictly isolated from owned rollups and requires dsphere-agent provenance
  const bench = await f.call('analytics.addBenchmark', {
    brand,
    platform: 'douyin',
    label: 'Rival Studio',
    handle: 'rival'
  })
  const badProvenance = await f.app.dispatch({
    v: 1,
    op: 'analytics.recordBenchmarkPost',
    data: {
      brand,
      benchmarkId: bench.id,
      title: 'Fake API Post',
      metrics: { views: 999999 },
      source: 'csv-import'
    }
  })
  assert.deepEqual(badProvenance, { ok: false, error: 'invalid' })

  await f.call('analytics.recordBenchmarkPost', {
    brand,
    benchmarkId: bench.id,
    title: 'Rival Breakout Video',
    metrics: { views: 999999 },
    hookTag: 'Pain-Point Hook',
    source: 'dsphere-agent'
  })
  const ovAfterBench = await f.call('analytics.overview', { brand, days: 30 })
  assert.equal(ovAfterBench.platformRollups.find((r) => r.platform === 'douyin')?.total, 4800)

  // Export bilingual SQLite reports
  const enRep = await f.call('analytics.exportReport', {
    brand,
    days: 30,
    locale: 'en',
    saveToFolder: false
  })
  assert.match(enRep.markdown, /Social Media Operations Review/)
  assert.match(enRep.markdown, /4,800/)
  const zhRep = await f.call('analytics.exportReport', {
    brand,
    days: 30,
    locale: 'zh-CN',
    saveToFolder: false
  })
  assert.match(zhRep.markdown, /社交运营复盘报告/)
})

test('FS-002 Posting Slots auto-slot next free time and Operator Playbooks always halt at human approval gate', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Harbor' })).active
  const acc = await f.call('account.add', { brand, platform: 'xiaohongshu', label: 'Harbor XHS' })

  const slot = await f.call('schedule.slotsSave', {
    brand,
    accountId: acc.id,
    weekday: new Date().getDay(),
    timeHhmm: '23:45',
    label: 'Evening Slot'
  })
  const slots = await f.call('schedule.slotsList', { brand })
  assert.equal(slots.length, 1)
  assert.equal(slots[0].id, slot.id)

  const suggested = await f.call('schedule.autoSlot', { brand, accountIds: [acc.id] })
  assert.equal(suggested.length, 1)
  assert(typeof suggested[0].suggestedAt === 'number' && suggested[0].suggestedAt > Date.now())

  // Playbooks seed cleanly, persist schedule toggle, and halt at awaiting-approval with 0 deliveries created
  const pbList = await f.call('playbooks.list', { brand })
  assert.equal(pbList.playbooks.length, 3)
  const morning = pbList.playbooks.find((p) => p.templateKey === 'morning-briefing')!

  await f.call('playbooks.save', {
    brand,
    id: morning.id,
    enabled: true,
    scheduleHhmm: '08:30',
    engine: 'codex'
  })
  const runResult = await f.call('playbooks.run', { brand, id: morning.id })
  assert.equal(runResult.status, 'awaiting-approval')
  assert.equal(runResult.steps[runResult.steps.length - 1].status, 'gate')

  const deliveries = f.app.state.db.prepare('SELECT COUNT(*) AS n FROM deliveries').get() as {
    n: number
  }
  assert.equal(deliveries.n, 0)
})
