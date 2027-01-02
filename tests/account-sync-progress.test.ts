import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { centerPreset, syncJobId } from '../src/shared/accountCenter'
import { fixture } from './support'

async function setup(t: TestContext) {
  const events: string[] = []
  const requestId = randomUUID()
  const f = fixture(t, (jobs) => {
    const job = jobs.find((j) => j.id === syncJobId(requestId))
    if (job) events.push(job.steps?.at(-1)?.key ?? job.stage)
  })
  const brand = (await f.call('workspace.create', { name: 'Field notes' })).active
  const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'Coast' })
  const instance = 'desk'
  await f.call('account.bindBrowser', { brand, id, instance })
  const key = { brand, id }
  const target = { ...key, instance, requestId, profile: true, workId: null }
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'Desk' }] })
  f.ports.session = async (_, __, run) =>
    run(async (method) => {
      const page = { url: centerPreset('douyin'), revision: 'r1', pageContextId: 'self' }
      if (method === 'page.open') return page
      if (method === 'page.observe')
        return {
          ...page,
          dom: {
            content:
              '<main><h1>Coast</h1><div>关注 0 粉丝 48</div><p>抖音号： coast_id</p><span>作品 6</span></main>'
          }
        }
      if (method === 'browser.sessions.list') return { sessions: [] }
      return {}
    })
  return { f, key, events, target }
}

test('sync emits ordered steps and keeps the previous profile until explicit review', async (t) => {
  const { f, key, events, target } = await setup(t)
  const { sample, session } = await f.call('account.sync', target)
  assert.deepEqual(events, ['queued', 'running', 'open', 'read', 'validate', 'session', 'stage'])
  assert.equal(session, 'unchecked')
  assert.equal(sample?.details.followers, '48')
  assert.equal(await f.call('account.center', key), null)
  assert(sample)
  await f.call('account.profileReview', { ...key, sample: sample.sample, accept: true })
  f.ports.detect = async () => {
    f.app.cancel(syncJobId(target.requestId))
    return { status: 'offline', instances: [] }
  }
  await assert.rejects(f.call('account.sync', target), /canceled/)
  assert.deepEqual(await f.call('account.center', key), sample)
  assert.equal(
    f.app.state.db.prepare('SELECT count(*) AS n FROM account_profiles WHERE accepted=0').get()?.n,
    0
  )
  assert.deepEqual(f.app.queue.list(), [])
})

test('session-only sync reports offline without opening a page', async (t) => {
  const { f, events, target } = await setup(t)
  f.ports.detect = async () => ({ status: 'offline', instances: [] })
  let calls = 0
  f.ports.session = async () => {
    calls++
    throw Error('unexpected page')
  }
  assert.deepEqual(await f.call('account.sync', { ...target, profile: false }), {
    sample: null,
    session: 'offline'
  })
  assert.deepEqual(events, ['queued', 'running', 'session'])
  assert.equal(calls, 0)
})
