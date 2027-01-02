import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Scheduler } from '../src/main/runtime/core/scheduler'
import { centerPreset } from '../src/shared/accountCenter'
import { fixture } from './support'

test('approved half-hour profile sync survives restart, respects pause, preserves user review and stops on identity change', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Writer' })).active
  const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'Harbor' })
  const key = { brand, id }
  const target = { ...key, instance: 'desk', workId: null }
  await f.call('account.bindBrowser', { ...key, instance: target.instance })
  let publicId = 'coast',
    followers = 20,
    opens = 0
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: 'desk', name: 'Desktop' }] })
  f.ports.session = async (_, __, run) =>
    run(async (method) => {
      const page = { url: centerPreset('douyin'), pageContextId: 'self', revision: 'r1' }
      if (method === 'page.open') {
        opens++
        return page
      }
      if (method === 'page.observe')
        return {
          ...page,
          dom: {
            content: `<main><h1>Harbor</h1><div>关注 0 粉丝 ${followers}</div><p>抖音号： ${publicId}</p><span>作品 6</span></main>`
          }
        }
      if (method === 'browser.sessions.list') return { status: 'signed-in' }
      assert.equal(method, 'agent.work.finish')
      return {}
    })
  const reference = (await f.call('account.profileRefresh', target)).sample
  const setup = { ...target, reference, revision: null, minutes: 30 as const }
  await assert.rejects(f.call('account.setSyncSchedule', setup), /stale/)
  await f.call('account.profileReview', { ...key, sample: reference, accept: true })
  const start = Date.now()
  const schedule = await f.call('account.setSyncSchedule', setup)
  assert(schedule?.due && schedule.due >= start + 1800000)
  const pending = await f.call('account.profileRefresh', target)
  f.restart()
  const scheduler = new Scheduler(f.app.state.db, async (brand) => {
    const reply = await f.app.dispatchForBrand(brand, 'social.due', { brand })
    return reply.ok && reply.result === true
  })
  const due = () => f.app.state.db.exec('UPDATE account_sync_schedules SET due=1')
  assert.equal(await scheduler.tick(), 0)
  due()
  scheduler.setPaused(true)
  assert.equal(await scheduler.tick(), 0)
  scheduler.setPaused(false)
  followers = 46
  assert.equal(await scheduler.tick(), 1)
  assert.equal(await scheduler.tick(), 0)
  assert.equal(opens, 3)
  assert.equal((await f.call('account.center', key))?.details.followers, '46')
  assert.equal(
    f.app.state.db.prepare('SELECT accepted FROM account_profiles WHERE sample=?').get(pending.sample)
      ?.accepted,
    0
  )
  publicId = 'another'
  followers = 90
  due()
  await scheduler.tick()
  assert.equal((await f.call('account.syncSchedule', key))?.due, null)
  assert.equal((await f.call('account.center', key))?.details.followers, '46')
  const attention = async () => (await f.call('analytics.overview', { brand, days: 7 })).needsYou
  assert.deepEqual(
    (await attention()).map((item) => item.target),
    [{ type: 'account', id }]
  )
  await f.call('account.setSyncSchedule', { ...setup, revision: schedule.revision, minutes: 0 })
  assert.equal(await f.call('account.syncSchedule', key), null)
  assert.deepEqual(await attention(), [])
})
