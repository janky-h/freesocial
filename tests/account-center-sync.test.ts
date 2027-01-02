import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './support'
import { centerPreset } from '../src/shared/accountCenter'

const instance = 'desk'

test('Weixin Official Account and Xiaohongshu Account Centers support DSphere profile sync and reject login redirects', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'MultiPlatform' })).active
  const remote = {
    accountId: 'acc-wx-coast',
    accountName: '海岸笔记',
    appId: 'wx-app',
    appName: '微信公众号',
    enabled: true,
    allowedActions: ['get', 'open']
  }
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'Desk' }] })
  f.ports.work = async () => ({ account: remote })
  const wxId = await f.call('work.import', {
    brand,
    instance,
    accountName: remote.accountName,
    accountId: remote.accountId,
    appId: remote.appId,
    handle: 'coast_wx'
  })

  const wxPreset = centerPreset('weixin-official')
  assert.equal(wxPreset, 'https://mp.weixin.qq.com/')

  let observedUrl = 'https://mp.weixin.qq.com/cgi-bin/home?t=home/index&lang=zh_CN&token=12345'
  f.ports.session = async (_, current, run) =>
    run(async (method, args) => {
      assert.equal(current, instance)
      const page = {
        pageContextId: 'wx-tab',
        revision: 'r1',
        url: observedUrl,
        accountId: remote.accountId,
        accountSite: 'own'
      }
      if (method === 'pages.list') return { pages: [], total: 0 }
      if (method === 'page.open') {
        assert.equal(args.url, wxPreset)
        assert.equal(args.accountId, remote.accountId)
        return page
      }
      if (method === 'page.observe') {
        return {
          ...page,
          dom: {
            content:
              '<main><h1>海岸笔记</h1><section><div><span>12,480</span><span>总用户数</span></div><div><span>386</span><span>昨日阅读</span></div><div><span>64</span><span>已群发</span></div></section></main>'
          }
        }
      }
      assert.equal(method, 'agent.work.finish')
      assert.deepEqual(args.keep, ['wx-tab'])
      return {}
    })

  const preview = await f.call('account.profileRefresh', {
    brand,
    id: wxId,
    instance,
    workId: remote.accountId
  })
  assert.equal(preview.details.name, '海岸笔记')
  assert.equal(preview.details.followers, '12,480')
  assert.equal(preview.details.likes, '386')
  assert.equal(preview.details.posts, '64')
  assert.equal(preview.details.following, null)

  const saved = await f.call('account.profileReview', {
    brand,
    id: wxId,
    sample: preview.sample,
    accept: true
  })
  assert.deepEqual(saved, preview)

  // Login redirect must be rejected with denied
  observedUrl = 'https://mp.weixin.qq.com/cgi-bin/loginpage'
  await assert.rejects(
    f.call('account.profileRefresh', { brand, id: wxId, instance, workId: remote.accountId }),
    /denied/
  )

  // Xiaohongshu creator studio with number-before-label and explicit ID
  const { id: xhsId } = await f.call('account.add', {
    brand,
    platform: 'xiaohongshu',
    label: 'Studio XHS'
  })
  await f.call('account.bindBrowser', { brand, id: xhsId, instance })
  f.ports.session = async (_, __, run) =>
    run(async (method) => {
      const page = {
        pageContextId: 'xhs-tab',
        revision: 'r2',
        url: 'https://creator.xiaohongshu.com/new/home'
      }
      if (method === 'page.open') return page
      if (method === 'page.observe') {
        return {
          ...page,
          dom: {
            content:
              '<main><h1>Studio XHS</h1><p>小红书号：xhs_9988</p><div>1.5万 粉丝数</div><div>20 关注数</div><div>8.2万 获赞与收藏</div><div>42 笔记</div></main>'
          }
        }
      }
      return {}
    })
  const xhsPreview = await f.call('account.profileRefresh', {
    brand,
    id: xhsId,
    instance,
    workId: null
  })
  assert.deepEqual(xhsPreview.details, {
    name: 'Studio XHS',
    publicId: 'xhs_9988',
    followers: '1.5万',
    following: '20',
    likes: '8.2万',
    posts: '42'
  })

  // Missing metric beside another counter must NOT steal the previous counter's number
  f.ports.session = async (_, __, run) =>
    run(async (method) => {
      const page = {
        pageContextId: 'wx-tab-2',
        revision: 'r3',
        url: 'https://mp.weixin.qq.com/cgi-bin/home?t=home/index',
        accountId: remote.accountId,
        accountSite: 'own'
      }
      if (method === 'page.open') return page
      if (method === 'page.observe') {
        return {
          ...page,
          dom: {
            content: '<main><h1>海岸笔记</h1><p>总用户数 8,835 昨日阅读 --</p></main>'
          }
        }
      }
      return {}
    })
  const noBleed = await f.call('account.profileRefresh', {
    brand,
    id: wxId,
    instance,
    workId: remote.accountId
  })
  assert.equal(noBleed.details.followers, '8,835')
  assert.equal(noBleed.details.likes, null)
})
