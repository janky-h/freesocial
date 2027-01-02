import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture, doc } from './support'
import { Scheduler } from '../src/main/runtime/core/scheduler'
import { hour, scheduleCheckpoints } from '../src/features/social/checkpoints'
import { recoverInterrupted } from '../src/features/operations/pilot'
import { readFileSync } from 'node:fs'

async function pilot(t: TestContext) {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Pilot' })).active
  const engine = await f.call('profile.save', {
    brand,
    region: 'custom',
    provider: 'custom',
    protocol: 'chat-completions',
    model: 'Test',
    key: '',
    baseUrl: 'http://127.0.0.1:38129/v1'
  })
  const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'North' })
  const instance = 'desk'
  await f.call('account.bindBrowser', { brand, id, instance })
  const config = { brand, id, instance, workId: null, engine, permitted: true as const }
  const db = f.app.state.db
  f.ports.approve = async (a) => a.purpose === 'watch'
  const now = Date.now()
  async function receipt(at: number, index: number) {
    const input = doc(brand)
    await f.call('brief.save', input)
    const url = 'https://www.douyin.com/video/' + (100000 + index)
    const delivery = randomUUID(),
      watch = randomUUID(),
      campaign = randomUUID()
    const binding = String(db.prepare('SELECT binding FROM read_grants').get()?.binding)
    db.prepare(
      'INSERT INTO campaigns(id,brand,title,pillar,created_at,updated_at) VALUES(?,?,?,?,?,?)'
    ).run(campaign, brand, 'Summer', 'Travel', at, at)
    db.prepare(
      'INSERT INTO campaign_variants(id,brand,campaign_id,account_id,updated_at) VALUES(?,?,?,?,?)'
    ).run(input.id, brand, campaign, id, at)
    db.prepare(
      "INSERT INTO deliveries(id,brand,doc,revision,account,binding,engine,identity,instance,due,state,created,mode,reference,evidence) VALUES(?,?,?,1,?,?,?,'i',?,?,'verified',?,'publish',?,'ok')"
    ).run(delivery, brand, input.id, id, binding, engine, instance, at, at, url)
    db.prepare(
      "INSERT INTO watches(id,brand,kind,url,account,binding,engine,identity,interval) VALUES(?,?,'post',?,?,?,?,'i',24)"
    ).run(watch, brand, url, id, binding, engine)
    db.prepare('INSERT INTO post_receipts VALUES (?,?,?,?)').run(delivery, watch, binding, at)
    function sample(time: number, views: number | null, scope = binding) {
      const key = randomUUID()
      db.prepare("INSERT INTO samples VALUES(?,?,?,'dsphere-agent',?,'rev',?,?,?,'[]',0)").run(
        key,
        watch,
        time,
        url,
        instance,
        engine,
        JSON.stringify({ views })
      )
      db.prepare('INSERT INTO sample_scope VALUES(?,?)').run(key, scope)
      return key
    }
    return { watch, url, delivery, sample }
  }
  return { f, config, db, brand, now, receipt }
}
test('verified checkpoints respect time, account, sample identity and approval snapshots after restart', async (t) => {
  const { f, config, db, brand, now, receipt } = await pilot(t)
  await f.call('checkpoints.enable', config)
  for (let i = 1; i <= 6; i++) {
    const at = now - (i + 4) * hour
    const peer = await receipt(at, i)
    peer.sample(at + 2 * hour, i)
  }
  const at = now - 2 * hour
  const post = await receipt(at, 0)
  post.sample(now - 1, 71)
  post.sample(now, 999, 'other-binding')
  post.sample(now + hour, 80)
  const key = post.sample(now, 0)
  db.exec("UPDATE campaigns SET pillar='Changed'")
  scheduleCheckpoints(db, brand, config.id)
  const scheduler = new Scheduler(db, async (b) => f.call('social.due', { brand: b }))
  assert.deepEqual(scheduler.dueBrands(), [brand])
  assert.equal(await scheduler.tick(), 1)
  assert.equal(
    db.prepare('SELECT sample FROM checkpoints WHERE delivery=? AND hours=2').get(post.delivery)?.sample,
    key
  )
  f.restart()
  const overview = await f.call('analytics.overview', { brand, days: 7 })
  assert.equal(overview.verifiedPubs, 7)
  assert.equal(overview.results[0].pillar, 'Travel')
  assert.deepEqual(
    overview.velocity.map((x) => x.postValue),
    [0, null, null, null]
  )
  assert.equal(overview.velocity[0].medianValue, 3.5)
  assert.equal(overview.velocity[0].peerCount, 6)
  const report = await f.call('analytics.exportReport', {
    brand,
    days: 7,
    saveToFolder: true,
    locale: 'en'
  })
  assert.equal(readFileSync(report.savedPath!, 'utf8'), report.markdown)
  assert.match(report.markdown, /Travel.+v1/)
  assert.match(report.markdown, /Median 3.5 \(n=6\)/)
  await f.call('account.bindBrowser', { brand, id: config.id, instance: 'another' })
  const changed = await f.call('analytics.overview', { brand, days: 7 })
  assert.equal(changed.results.length, 0)
  assert.equal(changed.platformRollups[0].total, null)
})
test('opt in, collect via selected engine, sleep through a checkpoint, revoke and recover', async (t) => {
  const { f, config, db, brand, now, receipt } = await pilot(t)
  assert.deepEqual(await f.call('checkpoints.list', { brand }), [])
  await f.call('checkpoints.enable', config)
  const { watch, url, delivery } = await receipt(now, 1)
  scheduleCheckpoints(db, brand, config.id)
  const scheduler = new Scheduler(db, async (b) => f.call('social.due', { brand: b }))
  let opened = 0
  const original = global.fetch
  t.after(() => {
    global.fetch = original
  })
  global.fetch = async (_url, init) => {
    const choices = JSON.parse(String(init?.body)).response_format.json_schema.schema.properties.choice
      .enum
    return Response.json({ choices: [{ message: { content: JSON.stringify({ choice: choices[0] }) } }] })
  }
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: 'desk', name: 'Desk' }] })
  f.ports.session = async (_signal, instance, run) =>
    run(async (method) => {
      assert.equal(instance, 'desk')
      if (method === 'browser.sessions.list') return { status: 'signed-in', accountLabel: 'North' }
      if (method === 'page.open') opened++
      if (method === 'page.open' || method === 'page.observe')
        return {
          url,
          revision: 'r1',
          pageContextId: 'post',
          semanticText: '作者 评论 时间',
          dom: {
            content:
              '<article><a href="/user/North">North</a><p>500 播放</p><p>0 点赞</p><p>1 评论</p></article><table><tr><td>读者</td></tr></table>'
          }
        }
      if (method === 'page.find') return { matches: [{ target: { id: 'row' } }], revision: 'r1' }
      if (method === 'wizard.collect')
        return { outcome: 'completed', rows: [{ 作者: '读者', 评论: '清楚', 时间: '刚刚' }] }
      return {}
    })
  let clock = now
  t.mock.method(Date, 'now', () => clock)
  assert.equal(await scheduler.tick(), 0)
  clock += 2 * hour
  await Promise.all([scheduler.tick(), scheduler.tick()])
  const rows = () =>
    db.prepare('SELECT state,error FROM checkpoints WHERE delivery=? ORDER BY hours').all(delivery)
  assert.equal(rows()[0].state, 'saved', JSON.stringify(rows()))
  assert.equal(opened, 1)
  assert.equal(db.prepare('SELECT interval FROM watches WHERE id=?').get(watch)?.interval, 24)
  assert.equal(db.prepare('SELECT COUNT(*) n FROM comments WHERE watch=?').get(watch)?.n, 1)
  clock = now + 26 * hour
  assert.equal(await scheduler.tick(), 1)
  assert.equal(rows()[1].state, 'missed')
  assert.equal(opened, 1)
  clock = now + 72 * hour
  db.exec('UPDATE profiles SET revision=revision+1')
  await scheduler.tick()
  assert.equal(rows()[2].state, 'paused')
  assert.equal(opened, 1)
  await f.call('checkpoints.disable', { brand, id: config.id })
  clock = now + 168 * hour
  assert.equal(await scheduler.tick(), 0)
  assert.equal(opened, 1)
  db.prepare("UPDATE deliveries SET state='uncertain' WHERE id=?").run(delivery)
  recoverInterrupted(db)
  assert.equal(db.prepare('SELECT state FROM deliveries WHERE id=?').get(delivery)?.state, 'uncertain')
})
