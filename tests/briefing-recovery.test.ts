import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'
import { briefingFeature, dueBriefings, localClock } from '../src/features/social/briefing'
import { setPref, Issue } from '../src/main/runtime/core/storage'
import { recoverInterrupted } from '../src/features/operations/pilot'

test('partial briefing persists each completed step and resumes only incomplete accounts', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Brief' })).active
  await f.call('playbooks.list', { brand })
  const accounts = await Promise.all(
    ['North', 'South', 'West'].map(
      async (label) => (await f.call('account.add', { brand, platform: 'douyin', label })).id
    )
  )
  const seen: string[] = []
  let fail = true
  const { ops } = briefingFeature({
    approve: async () => ({
      identity: 'test',
      targets: accounts.map((id) => ({ id, binding: id, reference: null }))
    }),
    read: async (_, __, target) => {
      seen.push(target.id)
      if (fail && target.id === accounts[1]) throw new Issue('needs-auth')
      return { readings: 5, partial: false }
    }
  })
  const config = {
    brand,
    accounts,
    engine: 'codex',
    profiles: false,
    zone: 'Asia/Shanghai',
    runNow: true,
    time: ''
  }
  const result = await ops['briefing.configure'].invoke(f.app.state, config)
  assert.deepEqual(
    result.run?.tasks.map((r) => r.status),
    ['done', 'failed', 'done']
  )
  f.restart()
  const after = await f.call('briefing.status', { brand })
  assert.equal(after.run?.canResume, true)
  fail = false
  const resumed = await ops['briefing.resume'].invoke(f.app.state, { brand, id: after.run!.id })
  assert.deepEqual(seen, [...accounts, accounts[1]])
  assert.equal(resumed.run?.status, 'done')
  assert.equal(f.app.state.db.prepare('SELECT COUNT(*) n FROM deliveries').get()?.n, 0)
  await assert.rejects(ops['briefing.resume'].invoke(f.app.state, { brand, id: after.run!.id }), /stale/)
  const db = f.app.state.db
  db.exec(
    "UPDATE briefing_runs SET status='running'; UPDATE briefing_steps SET status='reading' WHERE rowid=2"
  )
  recoverInterrupted(db)
  assert.deepEqual(
    (await f.call('briefing.status', { brand })).run?.tasks.map((r) => r.status),
    ['done', 'failed', 'done']
  )
  await f.call('briefing.disable', { brand })
  await assert.rejects(f.call('briefing.resume', { brand, id: after.run!.id }), /stale/)
})
test('IANA local dates skip missed days, spring forward and run once at the repeated hour', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Brief' })).active
  await f.call('playbooks.list', { brand })
  const id = (await f.call('account.add', { brand, platform: 'douyin', label: 'North' })).id
  const db = f.app.state.db
  const zone = 'America/New_York'
  const { ops, due } = briefingFeature({
    approve: async () => ({ identity: 'test', targets: [{ id, binding: id, reference: null }] }),
    read: async () => ({ readings: 1, partial: false })
  })
  let now = Date.parse('2026-03-08T06:59Z')
  t.mock.method(Date, 'now', () => now)
  const cfg = {
    brand,
    accounts: [id],
    engine: 'codex',
    profiles: false,
    zone,
    runNow: false,
    time: '02:30'
  }
  setPref(db, 'tray_mode', '1')
  await ops['briefing.configure'].invoke(f.app.state, cfg)
  assert.equal(dueBriefings(db, now).length, 0)
  now += 60000
  assert.equal(localClock(now, zone).time, '03:00')
  await due(f.app.state, dueBriefings(db, now)[0])
  assert.equal(dueBriefings(db, now).length, 0)
  now = Date.parse('2026-11-01T05:30Z')
  await ops['briefing.configure'].invoke(f.app.state, { ...cfg, time: '01:30' })
  await due(f.app.state, dueBriefings(db, now)[0])
  now += 3600000
  assert.equal(localClock(now, zone).time, '01:30')
  assert.equal(dueBriefings(db, now).length, 0)
  assert.equal(db.prepare('SELECT COUNT(*) n FROM briefing_runs').get()?.n, 2)
  setPref(db, 'tray_mode', '0')
  assert.equal(dueBriefings(db, now + 86400000).length, 0)
})
