import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { fixture, doc } from './support'
import { planner } from '../src/features/social/engine'
import { Issue } from '../src/main/runtime/core/storage'
import { siteFor } from '../src/features/social'
import { postPath } from '../src/features/social/browser'
async function start(t: TestContext) {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Night edition' })).active
  const remote = {
    appId: 'social',
    appName: 'Mastodon',
    accountId: 'portal',
    accountName: 'Test',
    enabled: true,
    allowedActions: ['get', 'open']
  }
  f.ports.work = async () => ({ account: remote, remark: '' })
  const account = await f.call('work.import', {
    brand,
    accountId: remote.accountId,
    appId: remote.appId,
    instance: 'test',
    accountName: remote.accountName,
    handle: 'test@mastodon.social'
  })
  const engine = await f.call('profile.save', {
    brand,
    region: 'custom',
    provider: 'custom',
    protocol: 'chat-completions',
    model: 'Fixture',
    key: '',
    baseUrl: 'http://127.0.0.1:38127/v1'
  })
  const original = global.fetch
  t.after(() => {
    global.fetch = original
  })
  const log = {
    requests: 0,
    submits: 0,
    unknown: false,
    badIdentity: false,
    down: false,
    failed: false,
    actions: [] as string[]
  }
  global.fetch = async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:38127/v1/chat/completions')
    assert(!new Headers(init?.headers).has('authorization'))
    log.requests++
    const req = JSON.parse(String(init?.body))
    const choice = req.response_format.json_schema.schema.properties.choice.enum[0]
    return Response.json({ choices: [{ message: { content: JSON.stringify({ choice }) } }] })
  }
  const source = doc(brand)
  await f.call('brief.save', source)
  const draft = { ...doc(brand), source: source.id, account, body: 'At dawn' }
  await f.call('brief.save', draft)
  const args = {
    brand,
    account,
    engine,
    id: draft.id,
    revision: 1,
    due: null,
    instance: 'test',
    audience: 'public' as const,
    permitted: true as const
  }
  const permalink = 'https://mastodon.social/@test/23'
  f.ports.session = async (_, instance, run) => {
    assert.equal(instance, 'test')
    let url = '',
      revision = 'r1'
    const page = () => ({
      url,
      accountSite: 'own',
      accountId: 'portal',
      revision,
      pageContextId: 'sample',
      authentication: { status: 'no-wall' },
      targets: {
        added: [
          { id: 'write', role: 'textbox', label: 'What is on your mind?', state: 'empty' },
          { id: 'send', role: 'button', label: 'Publish' }
        ]
      },
      dom: {
        content:
          url === permalink
            ? '<article><a href="/@test">@test</a><p>At dawn</p><div>42 reads</div><p>0 likes</p><p>1 comment</p></article><table><tr><td>Lin</td></tr></table>'
            : url.endsWith('explore')
              ? '<table><tr><td>Birds</td></tr></table>'
              : '<nav><a aria-label="My profile" href="/@' +
                (log.badIdentity ? 'other' : 'test') +
                '">Test</a></nav><form><textarea></textarea><span>Public</span></form>'
      }
    })
    return run(async (method, a, key) => {
      log.actions.push(method)
      if (log.down) throw new Issue('connection')
      if (method === 'page.open') {
        url = String(a.url)
        return page()
      }
      if (method === 'page.observe') return page()
      if (method === 'page.find') return { matches: [{ target: { id: 'row' } }], revision }
      if (method === 'wizard.collect')
        return {
          outcome: 'completed',
          rows:
            url === permalink
              ? [{ Comment: 'Great', Author: 'Lin', Time: '7 AM' }]
              : [{ Topic: 'Birds', Volume: '120' }]
        }
      if (method === 'page.action') {
        if (a.action === 'input') {
          assert.equal(a.text, 'At dawn')
          revision = 'r2'
          return { success: true, contentVerified: true, revision }
        }
        assert.equal(a.action, 'click')
        assert(key)
        assert.equal(a.targetId, 'send')
        log.submits++
        if (log.unknown) throw new Issue('unexpected')
        url = permalink
        return { success: true }
      }
      return {}
    })
  }
  return { f, brand, remote, draft, args, log, permalink }
}
test('selected engine controls each step and a lost response never triggers a second submission', async (t) => {
  const { f, args, brand, log, permalink, draft } = await start(t)
  await assert.rejects(f.call('delivery.approve', args), /canceled/)
  assert.equal(log.requests, 0)
  f.ports.approve = async () => true
  log.badIdentity = true
  await assert.rejects(f.call('delivery.approve', args), /denied/)
  assert.equal(log.submits, 0)
  log.badIdentity = false
  log.unknown = true
  await assert.rejects(f.call('delivery.approve', args), /unexpected/)
  assert.equal(log.submits, 1)
  assert.equal(log.requests, 4)
  f.restart()
  const job = (await f.call('social.list', { brand })).jobs[0]
  assert.equal(job.state, 'uncertain')
  assert.deepEqual(await f.call('social.posts', { brand }), [])
  await assert.rejects(f.call('delivery.approve', args), /duplicate/)
  await f.call('brief.save', { ...draft, body: 'new', revision: 1 })
  await assert.rejects(f.call('delivery.approve', { ...args, revision: 2 }), /duplicate/)
  await assert.rejects(
    f.call('delivery.verify', { brand, id: job.id, url: permalink + '?other' }),
    /denied/
  )
  await f.call('delivery.verify', { brand, id: job.id, url: permalink })
  assert.equal((await f.call('social.list', { brand })).jobs[0].state, 'verified')
  const posts = await f.call('social.posts', { brand })
  assert.equal(posts.length, 1)
  assert.equal(posts[0].url, permalink)
  assert.equal(posts[0].verified, true)
  assert.equal(log.submits, 1)
})
test('read-only monitoring persists zeros, missing values, comments, thresholds, history, stale samples and trends', async (t) => {
  const { f, args, brand, log, permalink } = await start(t)
  f.ports.approve = async () => true
  const watch = {
    brand,
    account: args.account,
    engine: args.engine,
    kind: 'post' as const,
    url: permalink,
    interval: 1 as const,
    threshold: 5,
    permitted: true as const
  }
  const id = await f.call('watch.save', watch)
  const first = (await f.call('social.list', { brand })).watches[0]
  assert.equal(first.history[0].metrics.reads, 42)
  assert.equal(first.history[0].metrics.likes, 0)
  assert.equal(first.history[0].metrics.views, undefined)
  assert.equal(first.threshold, 5)
  await f.call('comment.seen', { brand, id, key: first.comments[0].key })
  await f.call('watch.refresh', { brand, id })
  const trend = await f.call('watch.save', {
    ...watch,
    kind: 'trend',
    url: 'https://mastodon.social/explore'
  })
  await f.call('watch.pause', { brand, id: trend })
  log.down = true
  await assert.rejects(f.call('watch.refresh', { brand, id }), /connection/)
  f.restart()
  const state = await f.call('social.list', { brand })
  const post = state.watches.find((w) => w.id === id)!
  assert.equal(post.history.length, 2)
  assert.equal(post.interval, 0)
  assert.equal(post.error, 'connection')
  assert.equal(post.comments.length, 1)
  const today = String(f.app.state.db.prepare("SELECT date('now','localtime') AS day").get()?.day)
  const range = { brand, from: today, to: today }
  const daily = await f.call('watch.days', { ...range, id })
  assert.equal(daily.length, 1)
  assert.equal(daily[0].metrics.likes, 0)
  assert.equal(daily[0].collectedComments, 1)
  assert.equal((await f.call('watch.days', { ...range, id: trend }))[0].items[0].topic, 'Birds')
  assert(post.comments[0].seen)
  assert.equal(state.watches[0].history[0].items[0].topic, 'Birds')
  assert(!log.actions.includes('page.action'))
  assert.equal(log.submits, 0)
})
test('schedule revalidates draft revision, account rights and cancellation before dispatch', async (t) => {
  const { f, args, brand, log, draft, remote } = await start(t)
  f.ports.approve = async () => true
  const schedule = () => f.call('delivery.approve', { ...args, due: Date.now() + 10000 })
  const due = async () => {
    f.app.state.db.exec('UPDATE deliveries SET due=1+created')
    await new Promise((r) => setTimeout(r, 5))
    return f.call('social.due', { brand })
  }
  await f.call('delivery.cancel', { brand, id: await schedule() })
  assert.equal(await due(), false)
  await schedule()
  remote.enabled = false
  await assert.rejects(due(), /denied/)
  remote.enabled = true
  await schedule()
  await f.call('brief.save', { ...draft, revision: 1, body: 'different' })
  await assert.rejects(due(), /stale/)
  assert.equal(log.submits, 0)
})
test('planner refuses invented tools and destinations outside the reviewed post route', async () => {
  const decide = planner({
    key: 'example',
    signature: '',
    destination: '',
    ask: async () => JSON.stringify({ choice: 'other' })
  })
  await assert.rejects(decide('choose', ['open'], {}), /denied/)
  const l = {
    handle: 'test@mastodon.social',
    label: '',
    platform: 'mastodon',
    instance: 'x',
    accountId: '1',
    appId: '2',
    baseName: '',
    token: null,
    pending: null
  }
  const site = siteFor(l)
  assert(!postPath(site, 'https://elsewhere.invalid/@test/2'))
  assert.throws(() => siteFor({ ...l, platform: 'linkedin' }))
})

test('the same local engine drives writing and each permitted browser decision for all workflows', async (t) => {
  const { f, brand, args, log, permalink } = await start(t)
  const exe = join(f.dir, 'codex.exe')
  writeFileSync(exe, 'fake executable, never started')
  f.ports.agentPaths = async (_, id) => (id === 'codex' ? [exe] : [])
  f.ports.approve = async () => true
  const prompts: string[] = []
  f.ports.planAgent = async (_, launch, prompt) => {
    assert.deepEqual(launch, { id: 'codex', exe })
    prompts.push(prompt)
    if (prompt === 'Write something') return 'Suggestion'
    const request = JSON.parse(prompt.slice(prompt.indexOf('{"purpose":')))
    return JSON.stringify({ choice: request.choices[0] })
  }
  const engine = 'codex'
  const writing = { brand, engine, prompt: 'Write something' }
  assert.equal(await f.call('agent.write', writing), 'Suggestion')
  await assert.rejects(f.call('agent.write', { ...writing, engine: 'claude' }), /agent-unavailable/)
  const monitor = {
    brand,
    account: args.account,
    engine,
    interval: 1 as const,
    threshold: null,
    permitted: true as const
  }
  const post = { ...monitor, kind: 'post' as const, url: permalink }
  await assert.rejects(f.call('watch.save', { ...post, engine: 'guided:codex' }), /invalid/)
  await assert.rejects(
    f.call('delivery.approve', { ...args, engine: 'guided:codex', due: Date.now() + 60000 }),
    /invalid/
  )
  await f.call('watch.save', post)
  await f.call('watch.save', { ...monitor, kind: 'trend', url: 'https://mastodon.social/explore' })
  await f.call('delivery.approve', { ...args, engine })
  assert.equal(log.requests, 0)
  assert.equal(log.submits, 1)
  assert(prompts.length > 3)
  const summary = await f.call('social.list', { brand })
  assert.equal(summary.jobs[0].engine, engine)
  assert.equal(summary.watches.length, 2)
  assert(summary.watches.every((w) => w.engine === engine))
})
