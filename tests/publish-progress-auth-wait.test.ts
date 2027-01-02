import { test } from 'node:test'
import assert from 'node:assert/strict'
import { publish } from '../src/features/social/publish'
import { siteFor, type Link } from '../src/features/social'
import type { JobStep } from '../src/shared/types'

const wxLink: Link = {
  platform: 'weixin-official',
  handle: '海边日报',
  accountId: 'wx-acc-1',
  label: '海边日报',
  instance: 'inst-1',
  token: 'tok',
  appId: 'app-wx',
  baseName: '海边日报',
  pending: null,
  bindingKind: 'work'
}

test('publish waits for user sign-in on a DSphere auth wall without terminating and continues automatically', async () => {
  const site = siteFor(wxLink)
  const steps: JobStep[] = []
  let waitCalls = 0
  let signedIn = false
  let finishedKeep: string[] = []
  let rev = 1

  const res = await publish(
    {
      site,
      authWaitMs: 5000,
      authPollMs: 10,
      onProgress: (s) => steps.push(s),
      decide: async (_, choices) => choices[0],
      run: async (method, args) => {
        if (method === 'page.open') {
          return {
            pageContextId: 'ctx-wx-1',
            accountId: 'wx-acc-1',
            accountSite: 'own',
            url: 'https://mp.weixin.qq.com/cgi-bin/loginpage',
            revision: 'r0',
            authentication: { status: 'sign-in-wall', waitingOn: 'person' },
            dom: { content: '<div>微信扫一扫 扫码登录</div>' }
          }
        }
        if (method === 'page.wait' && args.until === 'authentication-cleared') {
          waitCalls++
          if (waitCalls === 1) return { timedOut: true, matched: false }
          signedIn = true
          return { timedOut: false, matched: true }
        }
        if (method === 'page.observe') {
          if (!signedIn) {
            return {
              pageContextId: 'ctx-wx-1',
              accountId: 'wx-acc-1',
              accountSite: 'own',
              url: 'https://mp.weixin.qq.com/cgi-bin/loginpage',
              revision: 'r0',
              authentication: { status: 'sign-in-wall', waitingOn: 'person' },
              dom: { content: '<div>微信扫一扫 扫码登录</div>' }
            }
          }
          return {
            pageContextId: 'ctx-wx-1',
            accountId: 'wx-acc-1',
            accountSite: 'own',
            url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?token=123',
            revision: 'r' + rev,
            authentication: { status: 'no-wall' },
            semanticText: '微信号：海边日报 公开可见',
            dom: { content: '<nav><span>微信号：海边日报</span></nav>', truncated: true },
            targets: {
              added: [
                { id: 'u', role: 'button', label: '上传封面', capabilities: ['upload-file'] },
                { id: 't', role: 'textbox', state: 'empty', label: '请输入标题' },
                { id: 'b', role: 'textbox', state: 'empty', label: '正文' },
                { id: 'd', role: 'button', label: '保存为草稿' }
              ]
            }
          }
        }
        if (method === 'page.action') {
          if (args.action === 'input') {
            rev++
            return { success: true, contentVerified: true, revision: 'r' + rev }
          }
          return { success: true }
        }
        if (method === 'agent.work.finish') {
          finishedKeep = (args.keep as string[]) || []
        }
        return {}
      }
    },
    '海边清晨日记',
    async () => 'commit-1',
    async () => ['up-cover'],
    ['image/png'],
    '今日观察',
    'draft'
  )

  assert.equal(waitCalls, 2)
  assert.equal(res.drafted, true)
  assert.deepEqual(finishedKeep, ['ctx-wx-1'])
  assert(steps.some((s) => s.key === 'auth-wait' && s.status === 'waiting-auth'))
  assert(steps.some((s) => s.key === 'auth-wait' && s.status === 'done'))
  assert(steps.some((s) => s.key === 'upload' && s.status === 'done'))
  assert(steps.some((s) => s.key === 'submit' && s.status === 'done'))
})

test('publish keeps the DSphere Browser sign-in tab open if auth wait times out', async () => {
  const site = siteFor(wxLink)
  let finishedKeep: string[] = []
  await assert.rejects(
    publish(
      {
        site,
        authWaitMs: 30,
        authPollMs: 10,
        decide: async (_, choices) => choices[0],
        run: async (method, args) => {
          if (method === 'page.open' || method === 'page.observe') {
            return {
              pageContextId: 'ctx-keep-1',
              accountId: 'wx-acc-1',
              accountSite: 'own',
              url: 'https://mp.weixin.qq.com/',
              revision: 'r0',
              authentication: { status: 'no-wall' },
              semanticText: '微信扫一扫 扫码登录 账号登录',
              dom: { content: '<div>微信扫一扫 扫码登录</div>' }
            }
          }
          if (method === 'page.wait') return { timedOut: true, matched: false }
          if (method === 'agent.work.finish') finishedKeep = (args.keep as string[]) || []
          return {}
        }
      },
      '正文',
      async () => 'commit-2',
      undefined,
      [],
      '标题',
      'draft'
    ),
    /needs-auth/
  )
  assert.deepEqual(finishedKeep, ['ctx-keep-1'])
})
