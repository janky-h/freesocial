import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { fixture } from './support'
import type { Approval } from '../src/features/social/ports'

export const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
)

// Controlled Xiaohongshu composer. Records every value typed into the page.
export async function campaignFixture(t: TestContext) {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Harbor' })).active
  const exe = join(f.dir, 'codex')
  writeFileSync(exe, '#!/bin/sh\nexit 0\n')
  chmodSync(exe, 0o755)
  f.ports.agentPaths = async (_s, id) => (id === 'codex' ? [exe] : [])
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: 'ds-1', name: 'Desk' }] })
  const approvals: Approval[] = []
  const control = {
    approve: true,
    reply: (_prompt: string) => JSON.stringify({ title: '海边日记', body: '清晨的渡轮。' }),
    prompts: [] as string[],
    typed: {} as Record<string, string>,
    uploads: 0,
    clicks: [] as string[],
    sessions: 0,
    failSubmit: false
  }
  f.ports.approve = async (a) => {
    approvals.push(a)
    return control.approve
  }
  f.ports.planAgent = async (_s, _l, prompt) => {
    const at = prompt.indexOf('{"purpose"')
    if (at >= 0) return JSON.stringify({ choice: JSON.parse(prompt.slice(at)).choices[0] })
    control.prompts.push(prompt)
    return control.reply(prompt)
  }
  const add = async (platform: string, label: string, handle = 'harbor1', bind = true) => {
    const { id } = await f.call('account.add', { brand, platform, label, handle })
    if (bind) await f.call('account.bindBrowser', { brand, id, instance: 'ds-1' })
    return id
  }
  const image = async () =>
    (await f.call('media.create', { brand, kind: 'png', bytes: new Uint8Array(PNG) })).id
  const video = async () => {
    const path = join(f.dir, 'clip.mp4')
    writeFileSync(path, Buffer.from('00000018667479706d70343200000000', 'hex'))
    f.ports.selectMedia = async () => path
    return (await f.call('media.import', { brand }))!.id
  }
  f.ports.session = async (_s, _i, run) => {
    control.sessions++
    let rev = 1
    let submitted = false
    const page = () => ({
      pageContextId: 'ctx',
      url: 'https://creator.xiaohongshu.com/publish/publish',
      revision: 'r' + rev,
      authentication: { status: 'no-wall' }
    })
    return run(async (method, args) => {
      if (method === 'upload') {
        control.uploads++
        return { uploadId: 'up' + control.uploads }
      }
      if (method === 'page.open') return page()
      if (method === 'page.observe') {
        if (submitted) {
          const text = `${control.typed.t} ${control.typed.b}`
          return {
            ...page(),
            url: 'https://www.xiaohongshu.com/explore/abc123',
            semanticText: text,
            dom: {
              content: `<article><a href="/user/profile/harbor1">harbor1</a><h1>${control.typed.t}</h1><p>${control.typed.b}</p><img src="https://example.com/a.png"></article>`
            }
          }
        }
        return {
          ...page(),
          semanticText: '小红书号：harbor1 公开可见',
          dom: { content: '<div>x</div>', truncated: true },
          targets: {
            added: [
              { id: 'u', role: 'button', label: '上传图片', capabilities: ['upload-file'] },
              { id: 't', role: 'textbox', label: '填写标题', state: 'empty' },
              { id: 'b', role: 'textbox', label: '填写正文', state: 'empty' },
              { id: 'd', role: 'button', label: '存草稿' },
              { id: 'p', role: 'button', label: '发布' }
            ]
          }
        }
      }
      if (method === 'page.action') {
        rev++
        const target = String(args.targetId)
        if (args.action === 'input') control.typed[target] = String(args.text)
        if (args.action === 'click') {
          control.clicks.push(target)
          if (control.failSubmit) throw new Error('lost')
          if (target === 'p') submitted = true
        }
        return { success: true, contentVerified: true, revision: 'r' + rev }
      }
      return { success: true }
    })
  }
  const deliveries = () =>
    f.app.state.db.prepare('SELECT * FROM deliveries WHERE brand=? ORDER BY rowid').all(brand) as Array<
      Record<string, string | number>
    >
  return { f, brand, add, image, video, approvals, control, deliveries }
}
