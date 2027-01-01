import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture } from './support'

// Minimal valid 1x1 PNG binary
const PNG_1X1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
  'hex'
)

test('content library links folders and individual markdown files, renders local media, and blocks traversal', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Editorial' })).active

  const contentDir = join(f.dir, 'articles')
  const nestedDir = join(contentDir, '2027')
  const gitDir = join(contentDir, '.git')
  const outsideDir = join(f.dir, 'outside')
  mkdirSync(nestedDir, { recursive: true })
  mkdirSync(gitDir, { recursive: true })
  mkdirSync(outsideDir, { recursive: true })

  writeFileSync(join(outsideDir, 'secret.md'), '# Secret\n\nShould not be readable.')
  writeFileSync(join(outsideDir, 'leak.png'), PNG_1X1)
  writeFileSync(join(gitDir, 'ignored.md'), '# Ignored')

  writeFileSync(join(nestedDir, 'cover.png'), PNG_1X1)
  const postPath = join(nestedDir, 'spring-launch.md')
  writeFileSync(
    postPath,
    [
      '---',
      'title: Spring Launch Notes',
      'tags: [product, launch]',
      'cover: ./cover.png',
      '---',
      '# Spring Launch Notes',
      '',
      'Fresh release notes with **bold** highlights and an image.',
      '',
      '![Cover](./cover.png)',
      '![Blocked escape](../../outside/leak.png)'
    ].join('\n')
  )

  const singleFile = join(f.dir, 'standalone.md')
  writeFileSync(singleFile, '# Standalone Note\n\nSingle linked markdown file.')

  f.ports.selectFolder = async () => contentDir
  const folderSource = await f.call('content.addFolder', { brand })
  assert.equal(folderSource?.kind, 'folder')

  f.ports.selectMarkdownFiles = async () => [singleFile]
  const addedFiles = await f.call('content.addFiles', { brand })
  assert.equal(addedFiles.length, 1)

  const listed = await f.call('content.list', { brand })
  assert.equal(listed.sources.length, 2)
  assert.equal(listed.items.length, 2)
  assert(listed.items.every((i) => !i.relativePath.includes('.git')))

  const springItem = listed.items.find((i) => i.fileName === 'spring-launch.md')!
  assert.equal(springItem.title, 'Spring Launch Notes')
  assert.deepEqual(springItem.tags, ['product', 'launch'])

  const doc = await f.call('content.read', { brand, path: springItem.path })
  assert.equal(doc.title, 'Spring Launch Notes')
  assert.equal(doc.media.length, 1)
  assert.equal(doc.media[0].name, 'cover.png')
  assert.match(doc.images['./cover.png'], /^data:image\/png;base64,/)
  assert.equal(doc.images['../../outside/leak.png'], undefined)

  // Path outside approved sources must be rejected.
  await assert.rejects(
    f.call('content.read', { brand, path: join(outsideDir, 'secret.md') }),
    /forbidden/
  )

  // Removing a source unlinks it without deleting files from disk.
  await f.call('content.removeSource', { brand, id: addedFiles[0].id })
  const afterRemove = await f.call('content.list', { brand })
  assert.equal(afterRemove.items.length, 1)
  assert.equal(existsSync(singleFile), true)
})

test('delivery.approveBatch adapts linked markdown through the operator agent and stages local media', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Publisher' })).active

  const contentDir = join(f.dir, 'posts')
  mkdirSync(contentDir, { recursive: true })
  writeFileSync(join(contentDir, 'photo.png'), PNG_1X1)
  const mdPath = join(contentDir, 'xhs-note.md')
  writeFileSync(
    mdPath,
    [
      '---',
      'title: Deep Dive on Browser Automation Workflow With Very Long Heading Beyond Platform Limit',
      'tags: [automation, dsphere]',
      '---',
      '# Deep Dive',
      '',
      '![Hero](./photo.png)',
      '',
      'Full markdown draft body explaining how FreeSocial automates publishing cleanly.'
    ].join('\n')
  )

  f.ports.selectFolder = async () => contentDir
  await f.call('content.addFolder', { brand })
  const listed = await f.call('content.list', { brand })
  const item = listed.items[0]

  // Bind a Work-imported Xiaohongshu account & local Codex agent
  const remote = {
    accountId: 'xhs-acc-1',
    appId: 'app-xhs',
    appName: '小红书',
    accountName: 'brandxhs',
    enabled: true,
    allowedActions: ['get', 'open']
  }
  f.ports.work = async (_, __, op) =>
    op === 'get' ? { account: remote, remark: '' } : { records: [remote], total: 1 }
  const accountId = await f.call('work.import', {
    brand,
    instance: 'ds-1',
    appId: 'app-xhs',
    accountId: 'xhs-acc-1',
    accountName: 'brandxhs',
    handle: 'brandxhs'
  })

  const fakeCodex = join(f.dir, 'codex')
  writeFileSync(fakeCodex, '#!/bin/sh\nexit 0\n')
  chmodSync(fakeCodex, 0o755)

  const agentPrompts: string[] = []
  f.ports.agentPaths = async (_signal, id) => (id === 'codex' ? [fakeCodex] : [])
  f.ports.planAgent = async (_signal, _launch, prompt) => {
    agentPrompts.push(prompt)
    if (prompt.includes('Prepare this finished Markdown post for publishing on')) {
      return JSON.stringify({
        title: 'DSphere 自动化发布指南',
        body: '用 Markdown 管理内容，由本地 Agent 自动适配小红书并发布。 #automation #dsphere'
      })
    }
    const jsonStart = prompt.indexOf('{"purpose"')
    const payload = jsonStart >= 0 ? JSON.parse(prompt.slice(jsonStart)) : { choices: ['stop'] }
    return JSON.stringify({ choice: payload.choices[0] })
  }
  f.ports.approve = async () => true
  let rev = 1
  let submitted = false
  f.ports.session = async (_signal, _instance, run) =>
    run(async (method, args) => {
      if (method === 'page.open') {
        return {
          pageContextId: 'ctx-1',
          accountId: 'xhs-acc-1',
          accountSite: 'own',
          url: 'https://creator.xiaohongshu.com/publish/publish',
          revision: 'r1',
          authentication: { status: 'no-wall' }
        }
      }
      if (method === 'page.observe') {
        if (!submitted) {
          return {
            pageContextId: 'ctx-1',
            accountId: 'xhs-acc-1',
            accountSite: 'own',
            url: 'https://creator.xiaohongshu.com/publish/publish',
            revision: 'r' + rev,
            authentication: { status: 'no-wall' },
            semanticText: 'brandxhs 公开可见',
            dom: { content: '<nav><span>brandxhs</span></nav>', truncated: true },
            targets: {
              added: [
                { id: 'u1', role: 'button', label: '上传图文', capabilities: ['upload-file'] },
                { id: 'f1', role: 'textbox', state: 'empty', label: '填写标题' },
                { id: 'f2', role: 'textbox', state: 'empty', label: '正文' },
                { id: 's1', role: 'button', label: '发布' }
              ]
            }
          }
        }
        return {
          pageContextId: 'ctx-1',
          accountId: 'xhs-acc-1',
          accountSite: 'own',
          url: 'https://creator.xiaohongshu.com/explore/post-123',
          revision: 'r' + rev,
          authentication: { status: 'no-wall' },
          semanticText: 'brandxhs DSphere 自动化发布指南 用 Markdown 管理内容',
          dom: { content: '<main>DSphere 自动化发布指南</main>' }
        }
      }
      if (method === 'page.action') {
        rev++
        if (args.targetId === 's1') submitted = true
        return { success: true, contentVerified: true, revision: 'r' + rev }
      }
      if (method === 'upload') return { success: true }
      return { success: true }
    })

  const res = await f.call('delivery.approveBatch', {
    brand,
    contentPath: item.path,
    attachments: [],
    audience: 'public',
    permitted: true,
    targets: [
      {
        account: accountId,
        engine: 'codex',
        instance: 'ds-1',
        mode: 'publish',
        due: null
      }
    ]
  })

  assert.equal(res.jobs.length, 1)
  assert(
    agentPrompts.some((p) => p.includes('Prepare this finished Markdown post for publishing on')),
    'linked agent should receive Markdown adaptation prompt'
  )
  const snap = await f.call('workspace.list', {})
  assert.equal(snap.media.length, 1)
  assert.equal(snap.media[0].name, 'photo.png')
  const social = await f.call('social.list', { brand })
  assert.equal(social.jobs.length, 1)
  assert.equal(social.jobs[0].docTitle, 'DSphere 自动化发布指南')
  assert.equal(social.jobs[0].attachmentCount, 1)
})

test('text-only markdown without local cover can publish to Weixin Official Account via linked agent', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'WeixinTextOnly' })).active
  const dir = join(f.dir, 'notes')
  mkdirSync(dir, { recursive: true })
  const mdPath = join(dir, 'report.md')
  writeFileSync(mdPath, '# 生产排查记录\n\n无本地封面图的纯文字 Markdown 文章。')
  f.ports.selectFolder = async () => dir
  await f.call('content.addFolder', { brand })
  const item = (await f.call('content.list', { brand })).items[0]

  const remote = {
    accountId: 'wx-1',
    appId: 'app-wx',
    appName: '微信公众号',
    accountName: '连续创业的 Janky',
    enabled: true,
    allowedActions: ['get', 'open']
  }
  f.ports.work = async (_, __, op) =>
    op === 'get' ? { account: remote, remark: '' } : { records: [remote], total: 1 }
  const accountId = await f.call('work.import', {
    brand,
    instance: 'ds-1',
    appId: 'app-wx',
    accountId: 'wx-1',
    accountName: '连续创业的 Janky',
    handle: '连续创业的 Janky'
  })
  const fakeCodex = join(f.dir, 'codex')
  writeFileSync(fakeCodex, '#!/bin/sh\nexit 0\n')
  chmodSync(fakeCodex, 0o755)
  f.ports.agentPaths = async (_signal, id) => (id === 'codex' ? [fakeCodex] : [])
  f.ports.planAgent = async (_signal, _launch, prompt) => {
    if (prompt.includes('Prepare this finished Markdown post for publishing on')) {
      return JSON.stringify({ title: '生产排查记录', body: '无本地封面图的纯文字 Markdown 文章。' })
    }
    const jsonStart = prompt.indexOf('{"purpose"')
    const payload = jsonStart >= 0 ? JSON.parse(prompt.slice(jsonStart)) : { choices: ['stop'] }
    return JSON.stringify({ choice: payload.choices[0] })
  }
  f.ports.approve = async () => true
  let rev = 1
  let submitted = false
  f.ports.session = async (_signal, _instance, run) =>
    run(async (method, args) => {
      if (method === 'page.open') {
        return {
          pageContextId: 'ctx-wx',
          accountId: 'wx-1',
          accountSite: 'own',
          url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?token=1',
          revision: 'r1',
          authentication: { status: 'no-wall' }
        }
      }
      if (method === 'page.observe') {
        if (!submitted) {
          return {
            pageContextId: 'ctx-wx',
            accountId: 'wx-1',
            accountSite: 'own',
            url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?token=1',
            revision: 'r' + rev,
            authentication: { status: 'no-wall' },
            semanticText: '微信号：连续创业的 Janky 公开可见',
            dom: { content: '<nav><span>微信号：连续创业的 Janky</span></nav>', truncated: true },
            targets: {
              added: [
                { id: 't1', role: 'textbox', state: 'empty', label: '请输入标题' },
                { id: 'b1', role: 'textbox', state: 'empty', label: '正文' },
                { id: 'd1', role: 'button', label: '保存为草稿' }
              ]
            }
          }
        }
        return {
          pageContextId: 'ctx-wx',
          accountId: 'wx-1',
          accountSite: 'own',
          url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?token=1',
          revision: 'r' + rev,
          authentication: { status: 'no-wall' },
          semanticText: '微信号：连续创业的 Janky 生产排查记录 已保存',
          dom: { content: '<main>生产排查记录</main>' }
        }
      }
      if (method === 'page.action') {
        rev++
        if (args.targetId === 'd1') submitted = true
        return { success: true, contentVerified: true, revision: 'r' + rev }
      }
      return { success: true }
    })

  const res = await f.call('delivery.approveBatch', {
    brand,
    contentPath: item.path,
    attachments: [],
    audience: 'public',
    permitted: true,
    targets: [{ account: accountId, engine: 'codex', instance: 'ds-1', mode: 'draft', due: null }]
  })
  assert.equal(res.jobs.length, 1)
  assert.equal(res.jobs[0].state, 'drafted')
})
