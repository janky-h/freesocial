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
      if (method === 'page.action') {
        if (args.action === 'input') {
          replySent = String(args.text)
          return { success: true, contentVerified: true, revision: 'r2' }
        }
        return { success: true }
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
  await f.call('comment.reply', {
    brand,
    id: discoveredPost.id,
    commentKey: refreshed.comments[0].key,
    engine,
    text: '感谢支持！',
    permitted: true
  })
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
