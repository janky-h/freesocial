import { test } from 'node:test'
import assert from 'node:assert/strict'
import { siteFor, type Link } from '../src/features/social'
import { fixture } from './support'

const makeLink = (platform: string, handle: string): Link => ({
  platform,
  handle,
  accountId: 'acc-1',
  label: handle,
  instance: 'inst-1',
  token: 'tok-1',
  appId: 'app-1',
  baseName: handle,
  pending: null,
  bindingKind: 'work'
})

test('siteFor accepts safe Unicode/Chinese handles while rejecting URL/path injection', () => {
  const wx = siteFor(makeLink('weixin-official', '海边日报官方号'))
  assert.equal(wx.origin, 'https://mp.weixin.qq.com')
  assert.equal(wx.url, 'https://mp.weixin.qq.com/')
  assert.equal(wx.handle, '海边日报官方号')

  const xhs = siteFor(makeLink('xiaohongshu', '小红书创作者_01'))
  assert.equal(xhs.origin, 'https://www.xiaohongshu.com')

  const dy = siteFor(makeLink('douyin', '抖音官方号'))
  assert.equal(dy.origin, 'https://www.douyin.com')

  const yt = siteFor(makeLink('youtube', '海边频道'))
  assert.equal(yt.origin, 'https://www.youtube.com')

  // Reject URL/query/path traversal characters
  for (const bad of ['bad?secret=true', '../etc', 'a/b', 'a\\b', 'name#frag', 'a&b=1', '']) {
    assert.throws(() => siteFor(makeLink('weixin-official', bad)), /invalid/)
    assert.throws(() => siteFor(makeLink('douyin', bad)), /invalid/)
  }
})

test('delivery.approveBatch succeeds for a Work-imported Chinese Weixin Official Account handle', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'CnPublish' })).active
  const remote = {
    accountId: 'wx-cn-1',
    appId: 'app-wx',
    appName: '微信公众号',
    accountName: '海边日报官方号',
    enabled: true,
    allowedActions: ['get', 'open']
  }
  f.ports.work = async (_, __, op) => {
    if (op === 'get') return { account: remote, remark: '' }
    return { records: [remote], total: 1 }
  }
  const accId = await f.call('work.import', {
    brand,
    instance: 'inst-1',
    appId: 'app-wx',
    accountId: 'wx-cn-1',
    accountName: '海边日报官方号',
    handle: '海边日报官方号'
  })
  const profId = await f.call('profile.save', {
    brand,
    provider: 'custom',
    region: 'custom',
    model: 'Runner',
    baseUrl: 'http://127.0.0.1:8080/v1',
    protocol: 'chat-completions',
    key: ''
  })
  const coverPath = f.dir + '/cover.png'
  const { writeFileSync } = await import('node:fs')
  writeFileSync(
    coverPath,
    Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    )
  )
  f.ports.selectMedia = async () => coverPath
  const cover = await f.call('media.import', { brand })
  assert(cover)
  f.ports.approve = async () => true
  const res = await f.call('delivery.approveBatch', {
    brand,
    title: '今日海边观察',
    body: '清晨第一班渡轮记录。',
    attachments: [cover.id],
    audience: 'public',
    permitted: true,
    targets: [
      {
        account: accId,
        engine: profId,
        instance: 'inst-1',
        mode: 'draft',
        due: Date.now() + 3600_000
      }
    ]
  })
  assert.equal(res.jobs.length, 1)
  assert.equal(res.jobs[0].state, 'scheduled')
})
