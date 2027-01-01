import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture } from './support'
import { invocation } from '../src/features/setup/launch'

// Minimal valid 1x1 PNG binary
const PNG_1X1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
  'hex'
)

test('each chat session keeps its context and attached files in a separate disk folder and cleans up on delete', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'IsolatedSessions' })).active
  const fakeCodex = join(f.dir, 'codex')
  writeFileSync(fakeCodex, '#!/bin/sh\nexit 0\n')
  chmodSync(fakeCodex, 0o755)
  f.ports.agentPaths = async (_signal, id) => (id === 'codex' ? [fakeCodex] : [])

  const prompts: string[] = []
  f.ports.planAgent = async (_signal, _launch, prompt) => {
    prompts.push(prompt)
    return '# Summary Draft\n\nSynthesized from attached notes.'
  }

  // Create two separate sessions and verify isolated folders on disk
  const s1 = await f.call('content.chatCreate', { brand, engine: 'codex', title: 'Session One' })
  const s2 = await f.call('content.chatCreate', { brand, engine: 'codex', title: 'Session Two' })
  assert.notEqual(s1.folderPath, s2.folderPath)
  assert.equal(existsSync(join(s1.folderPath, 'session.json')), true)
  assert.equal(existsSync(join(s2.folderPath, 'session.json')), true)

  // Attach a local Markdown reference file via picker to s1
  const srcNote = join(f.dir, 'brief.md')
  writeFileSync(srcNote, '# Product Brief\n\nKey metric: 99.9% uptime.')
  f.ports.selectChatFiles = async () => [srcNote]
  const afterPicker = await f.call('content.chatAttachFiles', {
    brand,
    sessionId: s1.session.id,
    engine: 'codex'
  })
  assert(afterPicker)
  assert.equal(afterPicker.files.length, 1)
  assert.equal(existsSync(afterPicker.files[0].path), true)
  assert(afterPicker.files[0].path.startsWith(join(s1.folderPath, 'files')))

  // Attach a dropped PNG image via bytes to s1
  const afterDrop = await f.call('content.chatAttachBytes', {
    brand,
    sessionId: s1.session.id,
    engine: 'codex',
    name: 'cover.png',
    mime: 'image/png',
    bytes: new Uint8Array(PNG_1X1)
  })
  assert.equal(afterDrop.files.length, 2)
  const imgFile = afterDrop.files.find((x) => x.name === 'cover.png')!
  assert.match(imgFile.previewUrl || '', /^data:image\/png;base64,/)
  assert.equal(existsSync(imgFile.path), true)

  // Sending a chat message includes attached text file context and writes transcript.md & latest.md
  const replied = await f.call('content.chatSend', {
    brand,
    sessionId: s1.session.id,
    engine: 'codex',
    message: 'Summarize the attached product brief.'
  })
  assert.equal(replied.messages.length, 2)
  assert(prompts[0].includes('Key metric: 99.9% uptime.'))
  assert(prompts[0].includes('cover.png'))
  assert(readFileSync(join(s1.folderPath, 'transcript.md'), 'utf8').includes('Summary Draft'))
  assert(
    readFileSync(join(s1.folderPath, 'latest.md'), 'utf8').includes('Synthesized from attached notes')
  )

  // Remove one file and confirm it is deleted from disk
  const afterRemove = await f.call('content.chatRemoveFile', {
    brand,
    sessionId: s1.session.id,
    fileId: imgFile.id
  })
  assert.equal(afterRemove.files.length, 1)
  assert.equal(existsSync(imgFile.path), false)

  // Delete s1 removes its entire disk folder while leaving s2 intact
  await f.call('content.chatDelete', { brand, id: s1.session.id })
  assert.equal(existsSync(s1.folderPath), false)
  assert.equal(existsSync(s2.folderPath), true)
  await assert.rejects(f.call('content.chatRead', { brand, id: s1.session.id }), /forbidden/)
})

test('chat session publishes full transcript + attached media via agent with model override', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'ChatPublish' })).active
  const fakeCodex = join(f.dir, 'codex')
  writeFileSync(fakeCodex, '#!/bin/sh\nexit 0\n')
  chmodSync(fakeCodex, 0o755)
  f.ports.agentPaths = async (_signal, id) => (id === 'codex' ? [fakeCodex] : [])

  const prompts: string[] = []
  const launchModels: Array<string | undefined> = []
  f.ports.planAgent = async (_signal, launch, prompt) => {
    prompts.push(prompt)
    launchModels.push(launch.model)
    if (prompt.includes('based on the full content creation chat session below')) {
      return JSON.stringify({
        title: 'AI 自动化运营实战',
        body: '通过对话打磨最终文案，附带原图自动适配小红书并发布。'
      })
    }
    if (prompt.includes('Make the tone sharper')) {
      return '# AI 自动化运营实战\n\n更精炼的第二版文案：三步完成多平台自动发布。'
    }
    if (prompt.includes('collaborating with the user')) {
      return '# 初始草稿\n\n第一版草稿内容。'
    }
    const jsonStart = prompt.indexOf('{"purpose"')
    const payload = jsonStart >= 0 ? JSON.parse(prompt.slice(jsonStart)) : { choices: ['stop'] }
    return JSON.stringify({ choice: payload.choices[0] })
  }

  // Turn 1 with explicit model override
  const turn1 = await f.call('content.chatSend', {
    brand,
    engine: 'codex',
    model: 'gpt-5.4',
    message: 'Draft a post about social media automation.'
  })
  assert.equal(turn1.messages.length, 2)
  assert.equal(turn1.session.title, '初始草稿')
  assert.equal(turn1.session.model, 'gpt-5.4')
  assert.equal(launchModels[0], 'gpt-5.4')
  assert.deepEqual(invocation('codex', 'gpt-5.4').args.slice(0, 3), ['exec', '-m', 'gpt-5.4'])
  assert.throws(() => invocation('codex', '--evil-flag'), /invalid/)

  // Attach a PNG image into the session folder
  await f.call('content.chatAttachBytes', {
    brand,
    sessionId: turn1.session.id,
    engine: 'codex',
    model: 'gpt-5.4',
    name: 'hero.png',
    mime: 'image/png',
    bytes: new Uint8Array(PNG_1X1)
  })

  // Turn 2 continues the same session with full prior context
  const turn2 = await f.call('content.chatSend', {
    brand,
    sessionId: turn1.session.id,
    engine: 'codex',
    model: 'gpt-5.4',
    message: 'Make the tone sharper and focus on 3 steps.'
  })
  assert.equal(turn2.messages.length, 4)
  assert(prompts[1].includes('Draft a post about social media automation.'))
  assert(prompts[1].includes('第一版草稿内容'))

  // Publish using the chat session to Xiaohongshu
  const remote = {
    accountId: 'xhs-chat-1',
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
    accountId: 'xhs-chat-1',
    accountName: 'brandxhs',
    handle: 'brandxhs'
  })
  f.ports.approve = async () => true
  let rev = 1
  let submitted = false
  f.ports.session = async (_signal, _instance, run) =>
    run(async (method, args) => {
      if (method === 'page.open') {
        return {
          pageContextId: 'ctx-xhs',
          accountId: 'xhs-chat-1',
          accountSite: 'own',
          url: 'https://creator.xiaohongshu.com/publish/publish',
          revision: 'r1',
          authentication: { status: 'no-wall' }
        }
      }
      if (method === 'page.observe') {
        if (!submitted) {
          return {
            pageContextId: 'ctx-xhs',
            accountId: 'xhs-chat-1',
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
          pageContextId: 'ctx-xhs',
          accountId: 'xhs-chat-1',
          accountSite: 'own',
          url: 'https://creator.xiaohongshu.com/explore/post-456',
          revision: 'r' + rev,
          authentication: { status: 'no-wall' },
          semanticText: 'brandxhs AI 自动化运营实战 通过对话打磨最终文案',
          dom: { content: '<main>AI 自动化运营实战</main>' }
        }
      }
      if (method === 'page.action') {
        rev++
        if (args.targetId === 's1') submitted = true
        return { success: true, contentVerified: true, revision: 'r' + rev }
      }
      if (method === 'upload') return { uploadId: 'up-1' }
      return { success: true }
    })

  const pub = await f.call('delivery.approveBatch', {
    brand,
    sessionId: turn1.session.id,
    attachments: [],
    audience: 'public',
    permitted: true,
    targets: [{ account: accountId, engine: 'codex', instance: 'ds-1', mode: 'publish', due: null }]
  })
  assert.equal(pub.jobs.length, 1)
  const adaptPrompt = prompts.find((p) =>
    p.includes('based on the full content creation chat session below')
  )
  assert(adaptPrompt, 'publishing agent must receive full chat session prompt')
  assert(adaptPrompt.includes('Draft a post about social media automation.'))
  assert(adaptPrompt.includes('Make the tone sharper and focus on 3 steps.'))
  assert(adaptPrompt.includes('hero.png'))

  // Attached PNG from session folder was auto-staged into workspace media assets
  const snap = await f.call('workspace.list', {})
  assert.equal(snap.media.length, 1)
  assert.equal(snap.media[0].name, 'hero.png')
})

test('text-only chat session without images can save draft to Weixin Official Account', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'WeixinTextOnly' })).active
  const fakeCodex = join(f.dir, 'codex')
  writeFileSync(fakeCodex, '#!/bin/sh\nexit 0\n')
  chmodSync(fakeCodex, 0o755)
  f.ports.agentPaths = async (_signal, id) => (id === 'codex' ? [fakeCodex] : [])
  f.ports.planAgent = async (_signal, _launch, prompt) => {
    if (prompt.includes('based on the full content creation chat session below')) {
      return JSON.stringify({ title: '生产排查记录', body: '无本地封面图的纯文字对话内容。' })
    }
    if (prompt.includes('collaborating with the user')) {
      return '# 生产排查记录\n\n无本地封面图的纯文字对话内容。'
    }
    const jsonStart = prompt.indexOf('{"purpose"')
    const payload = jsonStart >= 0 ? JSON.parse(prompt.slice(jsonStart)) : { choices: ['stop'] }
    return JSON.stringify({ choice: payload.choices[0] })
  }

  const chat = await f.call('content.chatSend', {
    brand,
    engine: 'codex',
    message: '写一篇生产排查记录'
  })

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
    sessionId: chat.session.id,
    attachments: [],
    audience: 'public',
    permitted: true,
    targets: [{ account: accountId, engine: 'codex', instance: 'ds-1', mode: 'draft', due: null }]
  })
  assert.equal(res.jobs.length, 1)
  assert.equal(res.jobs[0].state, 'drafted')
})
