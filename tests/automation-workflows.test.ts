import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'
import { Scheduler } from '../src/main/runtime/core/scheduler'
import { InstanceQueue } from '../src/main/runtime/core/queue'

async function setupLocalModel(t: TestContext, f: ReturnType<typeof fixture>, brand: string) {
  const engine = await f.call('profile.save', {
    brand,
    region: 'custom',
    provider: 'custom',
    protocol: 'chat-completions',
    model: 'AutoModel',
    key: '',
    baseUrl: 'http://127.0.0.1:38129/v1'
  })
  const original = global.fetch
  t.after(() => {
    global.fetch = original
  })
  global.fetch = async () => {
    throw new Error('override in test')
  }
  return engine
}

function mockModelChoice(pick?: (choices: string[], body: Record<string, unknown>) => string) {
  global.fetch = async (_url, init) => {
    const req = JSON.parse(String(init?.body))
    const choices: string[] = req.response_format.json_schema.schema.properties.choice.enum
    const choice = pick ? pick(choices, req) : choices[0]
    return Response.json({ choices: [{ message: { content: JSON.stringify({ choice }) } }] })
  }
}

test('per-instance FIFO queue serializes same-instance tasks and runs distinct instances concurrently', async () => {
  const order: string[] = []
  const events: number[] = []
  const queue = new InstanceQueue((jobs) => events.push(jobs.length))
  const ac = new AbortController()
  const p1 = queue.enqueue(
    { id: 'j1', brand: 'b1', kind: 'publish', account: 'a1', instance: 'inst-1' },
    ac.signal,
    async () => {
      order.push('j1:start')
      await new Promise((r) => setTimeout(r, 35))
      order.push('j1:end')
      return 'one'
    }
  )
  const p2 = queue.enqueue(
    { id: 'j2', brand: 'b1', kind: 'watch', account: 'a2', instance: 'inst-1' },
    ac.signal,
    async () => {
      order.push('j2:start')
      return 'two'
    }
  )
  const p3 = queue.enqueue(
    { id: 'j3', brand: 'b2', kind: 'watch', account: 'a3', instance: 'inst-2' },
    ac.signal,
    async () => {
      order.push('j3:start')
      return 'three'
    }
  )
  assert.deepEqual(await Promise.all([p1, p2, p3]), ['one', 'two', 'three'])
  assert(order.indexOf('j1:end') < order.indexOf('j2:start'))
  assert(order.indexOf('j3:start') < order.indexOf('j1:end'))
  assert.equal(queue.list().length, 0)
  assert(events.length >= 4)
})

test('direct DSphere Browser binding, session verification, tray mode and multi-brand scheduler run without Work Portal', async (t) => {
  const f = fixture(t)
  const brandA = (await f.call('workspace.create', { name: 'Brand A' })).active
  const engineA = await setupLocalModel(t, f, brandA)
  mockModelChoice()
  const accA = (
    await f.call('account.add', {
      brand: brandA,
      platform: 'xiaohongshu',
      label: 'XHS Main',
      handle: 'xhs001'
    })
  ).id
  await f.call('account.bindBrowser', { brand: brandA, id: accA, instance: 'ds-local' })
  f.ports.detect = async () => ({
    status: 'online',
    installation: 'detected',
    instances: [{ id: 'ds-local', name: 'DSphere Local' }]
  })
  f.ports.session = async (_sig, _inst, run) =>
    run(async (method, args) => {
      if (method === 'browser.sessions.list') return { status: 'signed-in' }
      if (method === 'page.open' || method === 'page.observe')
        return {
          url: 'https://www.xiaohongshu.com/explore',
          revision: 'r1',
          pageContextId: 'ctx1',
          authentication: { status: 'no-wall' },
          semanticText: '小红书热榜 话题 热度',
          dom: { content: '<h1>小红书热榜</h1><table><tr><td>秋季穿搭</td></tr></table>' }
        }
      if (method === 'page.find') return { matches: [{ target: { id: 't1' } }], revision: 'r1' }
      if (method === 'wizard.collect')
        return { outcome: 'completed', rows: [{ 话题: '秋季穿搭', 热度: '9.8万' }] }
      return {}
    })
  const verified = await f.call('account.verifySession', { brand: brandA, id: accA })
  assert.equal(verified.status, 'signed-in')
  await f.call('workspace.tray', { enabled: true })
  f.restart()
  const snap = await f.call('workspace.list', {})
  assert.equal(snap.trayMode, true)
  assert.equal(snap.accounts[0].sessionStatus, 'signed-in')
  assert.equal(snap.accounts[0].browserInstance, 'ds-local')

  f.ports.approve = async () => true
  await f.call('watch.save', {
    brand: brandA,
    account: accA,
    engine: engineA,
    kind: 'trend',
    url: 'https://www.xiaohongshu.com/explore',
    interval: 1,
    threshold: null,
    permitted: true
  })

  // Switch active workspace to Brand B and verify main-process scheduler still executes Brand A's due watch.
  await f.call('workspace.create', { name: 'Brand B' })
  f.app.state.db.exec('UPDATE watches SET due=1')
  const schedAll = await f.call('social.scheduleAll', {})
  assert.equal(schedAll.watches.length, 1)
  assert.equal(schedAll.watches[0].brandName, 'Brand A')
  const scheduler = new Scheduler(f.app.state.db, async (brand) => {
    const res = await f.app.dispatchForBrand(brand, 'social.due', { brand })
    return res.ok && res.result === true
  })
  const ran = await scheduler.tick()
  assert.equal(ran, 1)
  await f.call('workspace.select', { id: brandA })
  const listA = await f.call('social.list', { brand: brandA })
  assert.equal(listA.watches[0].history.length, 2)
  assert.equal(listA.watches[0].history[0].items[0].topic, '秋季穿搭')
})

test('batch publishing supports draft staging, multi-candidate engine choice, truncated DOM and auth-wall resume', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Ops' })).active
  const engine = await setupLocalModel(t, f, brand)
  mockModelChoice((choices) => choices.find((c) => c === 'target:btn-draft') || choices[0])
  const xhs = (
    await f.call('account.add', {
      brand,
      platform: 'xiaohongshu',
      label: 'XHS Studio',
      handle: 'xhs99'
    })
  ).id
  await f.call('account.bindBrowser', { brand, id: xhs, instance: 'ds-1' })
  const png = await f.call('media.create', {
    brand,
    kind: 'png',
    bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2])
  })
  f.ports.approve = async () => true
  let authWall = true
  let draftClicks = 0
  f.ports.session = async (_sig, _inst, run) =>
    run(async (method, args) => {
      if (method === 'upload') return { uploadId: 'up1' }
      if (method === 'page.open' || method === 'page.observe')
        return {
          url: 'https://creator.xiaohongshu.com/publish/publish',
          revision: 'r1',
          pageContextId: 'ctx-xhs',
          authentication: { status: authWall ? 'sign-in-wall' : 'no-wall' },
          semanticText: '小红书号：xhs99 公开可见',
          targets: {
            added: [
              { id: 'up', role: 'button', label: '上传图片', capabilities: ['upload-file'] },
              { id: 't', role: 'textbox', label: '填写标题', state: 'empty' },
              { id: 'b', role: 'textbox', label: '填写正文', state: 'empty' },
              { id: 'btn-draft', role: 'button', label: '存草稿' },
              { id: 'btn-draft-2', role: 'button', label: '保存草稿' }
            ]
          },
          dom: { content: '<div>truncated</div>', truncated: true }
        }
      if (method === 'page.action') {
        if (args.action === 'upload-file') return { success: true }
        if (args.action === 'input') return { success: true, contentVerified: true, revision: 'r1' }
        if (args.action === 'click') {
          assert.equal(args.targetId, 'btn-draft')
          draftClicks++
          return { success: true }
        }
      }
      return {}
    })

  const batch = await f.call('delivery.approveBatch', {
    brand,
    title: '秋日好物',
    body: '实拍测评分享',
    attachments: [png.id],
    audience: 'public',
    permitted: true,
    targets: [{ account: xhs, engine, instance: 'ds-1', mode: 'draft', due: null }]
  })
  assert.equal(batch.jobs.length, 1)
  assert.equal(batch.jobs[0].state, 'needs_user')
  assert.equal(batch.jobs[0].error, 'needs-auth')
  assert.equal(draftClicks, 0)

  // Clear auth wall in DSphere Browser and resume without duplicating.
  authWall = false
  await f.call('delivery.resume', { brand, id: batch.jobs[0].id })
  const summary = await f.call('social.list', { brand })
  assert.equal(summary.jobs[0].state, 'drafted')
  assert.equal(summary.jobs[0].mode, 'draft')
  assert.equal(summary.jobs[0].batch_id, batch.batchId)
  assert.equal(draftClicks, 1)
})

test('Posts sync reads the bound DSphere feed once, preserves schedules and ignores canceled or invalid results', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Posts' })).active
  const engine = await setupLocalModel(t, f, brand)
  mockModelChoice()
  const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'North' })
  const instance = 'ds-1'
  await f.call('account.bindBrowser', { brand, id, instance })
  const feed = 'https://creator.douyin.com/creator-micro/content/manage'
  const url = 'https://www.douyin.com/video/123456'
  const request = () => ({ brand, id, instance, workId: null, engine, requestId: randomUUID() })
  const opened: string[] = []
  let current = ''
  let stop = ''
  let rows = [{ 标题: 'First', 链接: '/video/123456', 点赞: '12' }]
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'Desk' }] })
  f.ports.approve = async (a) => a.purpose === 'sync' && [feed, url].includes(a.destination)
  f.ports.session = async (_signal, browser, run) =>
    run(async (method, args) => {
      assert.equal(browser, instance)
      if (method === 'browser.sessions.list') return { status: 'signed-in' }
      if (method === 'page.open') {
        current = String(args.url)
        opened.push(current)
      }
      if ((method === 'page.open' || method === 'page.observe') && current === url)
        return {
          url,
          revision: 'p1',
          pageContextId: 'post',
          semanticText: '作者 评论 时间',
          dom: {
            content:
              '<article><a href="/user/North">North</a><p>500 播放</p><p>0 点赞</p><p>1 评论</p></article><table><tr><td>读者</td></tr></table>'
          }
        }
      if (method === 'page.open' || method === 'page.observe')
        return {
          url: feed,
          revision: 'r1',
          pageContextId: 'feed',
          authentication: { status: 'no-wall' },
          semanticText: '作品管理 标题 链接 点赞',
          dom: { content: '<div><a href="/video/123456">新内容</a></div>' }
        }
      if (method === 'page.find')
        return { matches: [{ target: { id: 'row' } }], revision: current === feed ? 'r1' : 'p1' }
      if (method === 'wizard.collect') {
        if (current === url)
          return { outcome: 'completed', rows: [{ 作者: '读者', 评论: '清楚', 时间: '刚刚' }] }
        if (stop) f.app.cancel(stop)
        return { outcome: 'completed', rows }
      }
      return {}
    })
  await assert.rejects(f.call('posts.sync', { ...request(), instance: 'other' }), /stale/)
  await assert.rejects(f.call('posts.sync', { ...request(), postUrl: url }), /denied/)
  assert.equal(opened.length, 0)
  const outcome = { synced: 1, readings: 1, comments: 1, limited: 0, unavailable: [], partial: false }
  assert.deepEqual(await f.call('posts.sync', request()), outcome)
  const db = f.app.state.db
  assert.equal(db.prepare('SELECT count(*) n FROM watches').get()?.n, 2)
  assert.equal(db.prepare('SELECT due FROM watches').get()?.due, null)
  db.prepare("UPDATE watches SET interval=24,due=123456,workflow_id='keep'").run()
  const watch = () => db.prepare('SELECT * FROM watches ORDER BY id').all()
  const original = watch()
  rows = [
    { 标题: 'Edited', 链接: url, 点赞: '0' },
    { 标题: 'Duplicate', 链接: '/video/123456', 点赞: '0' },
    { 标题: 'Other site', 链接: 'https://example.org/video/1', 点赞: '9' }
  ]
  assert.deepEqual(await f.call('posts.sync', request()), { ...outcome, partial: true })
  assert.deepEqual(opened, [feed, url, feed, url])
  await f.call('posts.sync', { ...request(), postUrl: url })
  assert.deepEqual(opened, [feed, url, feed, url, url])
  assert.deepEqual(watch(), original)
  const posts = await f.call('social.posts', { brand })
  assert.equal(posts.length, 1)
  assert.equal(posts[0].url, url)
  assert.equal(posts[0].title, 'Edited')
  assert.equal(posts[0].listingLikes, '0')
  assert.equal(posts[0].metrics.views, 500)
  assert.equal(posts[0].metrics.likes, 0)
  assert.equal(posts[0].collectedComments, 1)
  assert.equal(posts[0].engine, engine)
  const postWatch = (await f.call('social.list', { brand })).watches.find((w) => w.kind === 'post')!
  assert.equal(postWatch.comments.length, 1)
  assert.equal(postWatch.comments[0].body, '清楚')
  const samples = db
    .prepare(
      'SELECT d.day,d.captured_comments FROM watch_days d JOIN samples s ON s.id=d.sample WHERE s.watch=?'
    )
    .all(postWatch.id)
  assert.equal(samples.length, 3)
  for (const row of samples) {
    assert.match(String(row.day), /^\d{4}-\d{2}-\d{2}$/)
    assert.equal(JSON.parse(String(row.captured_comments))[0].body, '清楚')
  }
  const day = String(samples[0].day)
  const daily = await f.call('watch.days', { brand, id: postWatch.id, from: day, to: day })
  assert.equal(daily.length, 1)
  assert.equal(daily[0].metrics.likes, 0)
  assert.equal(daily[0].collectedComments, 1)
  rows = [{ 标题: 'Invalid', 链接: 'https://example.org/video/1', 点赞: '9' }]
  await assert.rejects(f.call('posts.sync', request()), /unsupported/)
  rows = [{ 标题: 'Canceled', 链接: url, 点赞: '20' }]
  const pending = request()
  stop = 'posts-sync:' + pending.requestId
  await assert.rejects(f.call('posts.sync', pending), /canceled/)
  assert.deepEqual(await f.call('social.posts', { brand }), posts)
  assert.equal(db.prepare('SELECT count(*) n FROM samples').get()?.n, 5)
  stop = ''
  rows = [{ 标题: 'Briefing', 链接: url, 点赞: '12' }]
  await f.call('playbooks.list', { brand })
  let approvals = 0
  f.ports.approve = async (a) => {
    approvals++
    return a.purpose === 'sync'
  }
  const report = await f.call('briefing.configure', {
    brand,
    accounts: [id],
    engine,
    profiles: false,
    zone: 'Asia/Shanghai',
    runNow: true,
    time: ''
  })
  assert.equal(approvals, 1)
  assert.equal(report.run?.tasks[0].readings, 1, JSON.stringify(report.run))
  assert.equal(db.prepare('SELECT count(*) n FROM samples').get()?.n, 7)
  assert.equal(db.prepare('SELECT count(*) n FROM reply_attempts').get()?.n, 0)
})

test('account discovery auto-enrolls posts, comments deduplicate across relative timestamps and approved replies work', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Monitor' })).active
  const engine = await setupLocalModel(t, f, brand)
  mockModelChoice()
  const dy = (
    await f.call('account.add', {
      brand,
      platform: 'douyin',
      label: 'DY Brand',
      handle: 'dy888'
    })
  ).id
  await f.call('account.bindBrowser', { brand, id: dy, instance: 'ds-1' })
  f.ports.approve = async () => true

  let relativeTime = '1小时前'
  let replySent = ''
  const stages: string[] = []
  let interrupted = true
  let currentUrl = ''
  f.ports.session = async (_sig, _inst, run) =>
    run(async (method, args) => {
      if (method === 'workflows.list') return { workflows: [{ id: 'wf-post-1', name: 'Saved' }] }
      if (method === 'page.open') currentUrl = String(args.url)
      if (method === 'page.open' || method === 'page.observe') {
        if (currentUrl.includes('/content/manage'))
          return {
            url: currentUrl,
            revision: 'r1',
            pageContextId: 'ctx-feed',
            authentication: { status: 'no-wall' },
            semanticText: '作品管理 标题 链接 点赞',
            dom: { content: '<div><a href="/video/123456">秋季新品发布</a></div>' }
          }
        return {
          url: currentUrl,
          revision: 'r2',
          pageContextId: 'ctx-post',
          authentication: { status: 'no-wall' },
          semanticText: '作者 评论 时间',
          targets: {
            added: [
              { id: 'cbox', role: 'textbox', label: '说点什么' },
              { id: 'csend', role: 'button', label: '发送' }
            ]
          },
          dom: {
            content:
              '<article><a href="/user/dy888">@dy888</a><p>500 播放</p><p>20 点赞</p><p>1 评论</p></article><table><tr><td>小王</td></tr></table>'
          }
        }
      }
      if (method === 'page.find')
        return {
          matches: [{ target: { id: 'row1' } }],
          revision: currentUrl.includes('/content/manage') ? 'r1' : 'r2'
        }
      if (method === 'wizard.collect') {
        if (String(args.records).includes('近期内容'))
          return {
            outcome: 'completed',
            rows: [{ 标题: '秋季新品发布', 链接: 'https://www.douyin.com/video/123456', 点赞: '20' }]
          }
        return {
          outcome: 'completed',
          rows: [{ 作者: '小王', 评论: '很实用！', 时间: relativeTime }]
        }
      }
      if (method === 'browser.sessions.list') return { status: 'signed-in' }
      if (method === 'page.script') {
        const input = args.input as { stage: string; author: string; body: string; text: string }
        assert.equal(input.author, '小王')
        assert.equal(input.body, '很实用！')
        stages.push(input.stage)
        if (input.stage === 'send') {
          assert.equal(
            f.app.state.db.prepare('SELECT state FROM reply_attempts').get()?.state,
            'uncertain'
          )
          assert.equal(replySent, '')
          replySent = input.text
          if (interrupted) throw Error('disconnect')
        }
        const value = { open: 'opened', input: 'typed', send: 'submitted', verify: 'verified' }[
          input.stage
        ]
        return { value, final: { url: currentUrl, revision: 'r3' } }
      }
      return {}
    })

  // 1. Account discovery auto-enrolls the discovered video URL as a post watch.
  await f.call('watch.save', {
    brand,
    account: dy,
    engine,
    kind: 'account',
    url: 'https://creator.douyin.com/creator-micro/content/manage',
    interval: 0,
    threshold: null,
    permitted: true
  })
  let list = await f.call('social.list', { brand })
  const discoveredPost = list.watches.find(
    (w) => w.kind === 'post' && w.url === 'https://www.douyin.com/video/123456'
  )
  assert(discoveredPost, 'Account discovery should auto-enroll valid post monitor')

  const feed = list.watches.find((w) => w.kind === 'account')!
  f.app.state.db
    .prepare('UPDATE watches SET interval=24, threshold=500 WHERE id=?')
    .run(discoveredPost.id)
  await f.call('watch.refresh', { brand, id: feed.id })
  const saved = (await f.call('social.list', { brand })).watches.find((w) => w.id === discoveredPost.id)!
  assert.equal(saved.interval, 24)
  assert.equal(saved.threshold, 500)
  assert.deepEqual(
    (await f.call('social.posts', { brand })).map((p) => p.title),
    ['秋季新品发布']
  )

  // 2. Refresh post twice with shifting relative timestamp ("1小时前" -> "2小时前") and verify zero duplicate comment rows!
  await f.call('watch.refresh', { brand, id: discoveredPost.id })
  relativeTime = '2小时前'
  await f.call('watch.refresh', { brand, id: discoveredPost.id })
  list = await f.call('social.list', { brand })
  const refreshed = list.watches.find((w) => w.id === discoveredPost.id)!
  assert.equal(refreshed.comments.length, 1)
  assert.equal(refreshed.comments[0].posted, '2小时前')
  assert.equal(refreshed.comments[0].seen, 0)

  // 3. Approved DSphere reply sends once and marks the comment read.
  const request = {
    brand,
    id: discoveredPost.id,
    commentKey: refreshed.comments[0].key,
    engine,
    target: {
      id: dy,
      instance: 'ds-1',
      workId: null,
      postUrl: discoveredPost.url,
      author: '小王',
      body: '很实用！'
    },
    text: '感谢支持！',
    permitted: true as const
  }
  await assert.rejects(
    f.call('comment.reply', { ...request, target: { ...request.target, body: 'Changed' } }),
    /stale/
  )
  await assert.rejects(
    f.call('comment.reply', { ...request, target: { ...request.target, instance: 'different' } }),
    /stale/
  )
  f.ports.approve = async () => false
  await assert.rejects(f.call('comment.reply', request), /canceled/)
  assert.equal(replySent, '')
  f.ports.approve = async (a) =>
    a.purpose === 'reply' && a.commentAuthor === request.target.author && a.description === request.text
  await assert.rejects(f.call('comment.reply', request), /reply-unconfirmed/)
  interrupted = false
  f.restart()
  assert.equal(
    await f.call('comment.pending', { brand, id: request.id, commentKey: request.commentKey }),
    request.text
  )
  await assert.rejects(f.call('comment.reply', request), /reply-unconfirmed/)
  await assert.rejects(f.call('comment.reply', { ...request, text: 'changed' }), /reply-unconfirmed/)
  f.ports.approve = async (a) => a.purpose === 'watch'
  await f.call('comment.reply', { ...request, verifyOnly: true })
  assert.deepEqual(stages, ['open', 'input', 'send', 'verify'])
  assert.equal(f.app.state.db.prepare('SELECT evidence FROM reply_attempts').get()?.evidence, 'r3')
  assert.equal(
    await f.call('comment.pending', { brand, id: request.id, commentKey: request.commentKey }),
    null
  )
  await assert.rejects(f.call('comment.reply', request), /reply-unavailable/)
  assert.equal(replySent, '感谢支持！')
  list = await f.call('social.list', { brand })
  assert.equal(list.watches.find((w) => w.id === discoveredPost.id)!.comments[0].seen, 1)
})

test('automation binding connects a local agent to DSphere Browser, verifies readiness and syncs data across restarts', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Binding Ops' })).active
  const { writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const fakeCodex = join(f.dir, 'codex.exe')
  writeFileSync(fakeCodex, 'fixture-only')
  f.ports.agentPaths = async (_sig, id) => (id === 'codex' ? [fakeCodex] : [])
  f.ports.planAgent = async (_sig, launch, prompt) => {
    assert.equal(launch.id, 'codex')
    const req = JSON.parse(prompt.slice(prompt.indexOf('{"purpose":')))
    return JSON.stringify({ choice: req.choices[0] })
  }
  f.ports.detect = async () => ({
    status: 'online',
    installation: 'detected',
    instances: [{ id: 'ds-main', name: 'DSphere Main' }]
  })

  const bound = await f.call('automation.bind', { brand, engine: 'codex', instance: 'ds-main' })
  assert.equal(bound?.engine, 'codex')
  assert.equal(bound?.instance, 'ds-main')
  assert.equal(bound?.status, 'bound')

  const tested = await f.call('automation.test', { brand })
  assert.equal(tested.status, 'verified')
  assert.equal(tested.instanceName, 'DSphere Main')

  // Add a bound account and a trend watch, then sync with DSphere Browser using the binding.
  const xhs = (
    await f.call('account.add', {
      brand,
      platform: 'xiaohongshu',
      label: 'XHS Sync',
      handle: 'xhs-sync'
    })
  ).id
  await f.call('account.bindBrowser', { brand, id: xhs, instance: 'ds-main' })
  f.ports.approve = async () => true
  f.ports.session = async (_sig, _inst, run) =>
    run(async (method) => {
      if (method === 'browser.sessions.list') return { status: 'signed-in' }
      if (method === 'page.open' || method === 'page.observe')
        return {
          url: 'https://www.xiaohongshu.com/explore',
          revision: 'r1',
          pageContextId: 'ctx-sync',
          authentication: { status: 'no-wall' },
          semanticText: '小红书热榜 话题 热度',
          dom: { content: '<h1>小红书热榜</h1><table><tr><td>冬日露营</td></tr></table>' }
        }
      if (method === 'page.find') return { matches: [{ target: { id: 'row' } }], revision: 'r1' }
      if (method === 'wizard.collect')
        return { outcome: 'completed', rows: [{ 话题: '冬日露营', 热度: '5.2万' }] }
      return {}
    })
  await f.call('watch.save', {
    brand,
    account: xhs,
    engine: 'codex',
    kind: 'trend',
    url: 'https://www.xiaohongshu.com/explore',
    interval: 0,
    threshold: null,
    permitted: true
  })

  const synced = await f.call('automation.sync', { brand })
  assert.equal(synced.verifiedAccounts, 1)
  assert.equal(synced.refreshedWatches, 1)
  assert.equal(synced.failedWatches, 0)

  // Verify binding persists across restart and can be unbound cleanly.
  f.restart()
  const snap = await f.call('workspace.list', {})
  assert.equal(snap.automationBinding?.engine, 'codex')
  assert.equal(snap.automationBinding?.instance, 'ds-main')
  assert.equal(snap.automationBinding?.status, 'verified')
  assert.equal(snap.accounts[0].sessionStatus, 'signed-in')

  assert.equal(await f.call('automation.bind', { brand, engine: null, instance: null }), null)
  assert.equal((await f.call('workspace.list', {})).automationBinding, null)
})
