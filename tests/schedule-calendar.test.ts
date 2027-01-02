import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { doc, fixture } from './support'

test('a calendar cancellation matches the actual queued job and cannot stop a job already claimed', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Harbor' })).active
  const account = (await f.call('account.add', { brand, platform: 'douyin', label: 'Coast' })).id
  const due = new Date(2032, 1, 29, 18, 15).getTime()
  const insert = f.app.state.db
    .prepare(`INSERT INTO deliveries(id,brand,doc,revision,account,binding,engine,identity,instance,due,state,created,mode,batch_id)
    VALUES(?,?,?,?,?,'b','codex','i','desk',?,'scheduled',?,'publish','one-batch')`)
  const jobs: string[] = []
  for (let i = 0; i < 101; i++) {
    const post = await f.call('brief.save', {
      ...doc(brand),
      title: 'Post ' + i,
      body: 'Keep this content'
    })
    const job = randomUUID()
    jobs.push(job)
    insert.run(job, brand, post.id, post.revision, account, due + i, Date.now())
  }
  const list = await f.call('social.scheduleAll', {})
  assert.equal(list.deliveries.length, 101)
  assert.equal(list.deliveries[100].title, 'Post 100')
  const input = { brand, id: jobs[0], scheduled: { account, due } }
  await assert.rejects(
    f.call('delivery.cancel', { ...input, scheduled: { account, due: due + 1 } }),
    /stale/
  )
  await assert.rejects(
    f.call('delivery.cancel', { ...input, scheduled: { account: randomUUID(), due } }),
    /stale/
  )
  await f.call('workspace.create', { name: 'Elsewhere' })
  await assert.rejects(f.call('delivery.cancel', input), /forbidden/)
  await f.call('workspace.select', { id: brand })
  await f.call('delivery.cancel', input)
  const state = f.app.state.db.prepare('SELECT state FROM deliveries WHERE id=?')
  assert.equal(state.get(jobs[0])?.state, 'cancelled')
  assert.equal(state.get(jobs[1])?.state, 'scheduled')
  assert.equal(f.app.state.db.prepare('SELECT count(*) AS n FROM revisions').get()?.n, 101)
  f.app.state.db.prepare("UPDATE deliveries SET state='preparing' WHERE id=?").run(jobs[1])
  let aborted = false
  const running = f.app.queue.enqueue(
    { brand, account, instance: 'desk', id: jobs[1], kind: 'publish' },
    new AbortController().signal,
    async (signal) => {
      await assert.rejects(
        f.call('delivery.cancel', { brand, id: jobs[1], scheduled: { account, due: due + 1 } }),
        /stale/
      )
      aborted = signal.aborted
    }
  )
  await running
  assert.equal(aborted, false)
  assert.equal(state.get(jobs[1])?.state, 'preparing')
  f.restart()
  assert.equal((await f.call('social.scheduleAll', {})).deliveries.length, 100)
})
