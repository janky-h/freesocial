import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { fixture } from './support'
import { centerPreset } from '../src/shared/accountCenter'

const url = 'https://www.douyin.com/user/self?from_tab_name=main'
const instance = 'desk'

async function local(t: TestContext) {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Writer' })).active
  const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'Harbor' })
  await f.call('account.bindBrowser', { brand, id, instance })
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'Desk' }] })
  return { f, key: { brand, id }, target: { brand, id, instance, workId: null } }
}

test('the account name suffices and the stored URL is validated on edit and used after restart', async (t) => {
  const { f, key, target } = await local(t)
  assert.equal(centerPreset('douyin'), url)
  const fields = {
    ...key,
    platform: 'douyin',
    before: { label: 'Harbor', handle: '' },
    label: 'New name'
  }
  for (const centerUrl of [
    'https://www.douyin.com.example.org/',
    'https://www.douyin.com/user/self?token=secret',
    'https://example@www.douyin.com/',
    'https://www.douyin.com/logout'
  ]) {
    await assert.rejects(f.call('account.update', { ...fields, centerUrl }), /invalid/)
  }
  const centerUrl = 'https://www.douyin.com/user/example'
  await f.call('account.update', { ...fields, centerUrl })
  f.restart()
  const [a] = (await f.call('workspace.list', {})).accounts
  assert.equal(a.centerUrl, centerUrl)
  assert.equal(a.label, 'New name')
  f.ports.session = async (_, current, run) =>
    run(async (method, args) => {
      assert.equal(current, instance)
      if (method === 'pages.list') return { pages: [], total: 0 }
      if (method === 'page.open') {
        assert.equal(args.url, centerUrl)
        assert.equal(args.sessionGroup, 'default')
        return { pageContextId: 'tab' }
      }
      assert.equal(method, 'agent.work.finish')
      assert.deepEqual(args.keep, ['tab'])
      return {}
    })
  assert.equal(await f.call('account.open', { ...target, center: true }), 'local')
  await assert.rejects(f.call('account.profileRefresh', target), /unsupported/)
})

test('editing an old account without a username input preserves the original public ID', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Studio' })).active
  const before = { label: 'Brand', handle: 'legacy' }
  const { id } = await f.call('account.add', { brand, platform: 'douyin', ...before })
  await f.call('account.update', {
    brand,
    id,
    platform: 'douyin',
    before,
    label: 'Renamed',
    centerUrl: url
  })
  assert.equal((await f.call('workspace.list', {})).accounts[0].handle, 'legacy')
})

test('review only associates a saved Douyin observation with its original browser binding', async (t) => {
  const { f, target, key } = await local(t)
  let destination = url
  f.ports.session = async (_, current, run) =>
    run(async (method, args) => {
      assert.equal(current, instance)
      const page = { pageContextId: 'one', revision: 'r1', url: destination }
      if (method === 'pages.list') return { pages: [], total: 0 }
      if (method === 'page.open') {
        assert.equal(args.url, url)
        assert.equal(args.sessionGroup, 'default')
        return page
      }
      if (method === 'page.observe')
        return {
          ...page,
          dom: {
            content:
              '<main><div hidden>粉丝 99 抖音号： wrong_id </div><h1>Sample</h1><div>关注 0 粉丝 1.2万</div><p>抖音号： test_id</p><span>作品 8</span> 私密作品 4</main>'
          }
        }
      assert.equal(method, 'agent.work.finish')
      assert.deepEqual(args.keep, ['one'])
      return {}
    })
  const preview = await f.call('account.profileRefresh', target)
  assert.deepEqual(preview.details, {
    name: 'Sample',
    publicId: 'test_id',
    following: '0',
    followers: '1.2万',
    likes: null,
    posts: '8'
  })
  assert.equal(await f.call('account.center', key), null)
  assert.deepEqual(
    await f.call('account.profileReview', { ...key, sample: preview.sample, accept: true }),
    preview
  )
  f.restart()
  destination = 'https://www.douyin.com/login'
  await assert.rejects(f.call('account.profileRefresh', target), /denied/)
  assert.deepEqual(await f.call('account.center', key), preview)
  destination = url
  const next = await f.call('account.profileRefresh', target)
  assert.deepEqual(
    await f.call('account.profileReview', { ...key, sample: next.sample, accept: false }),
    preview
  )
  const pending = await f.call('account.profileRefresh', target)
  await f.call('account.bindBrowser', { ...key, instance: 'other' })
  await assert.rejects(
    f.call('account.profileReview', { ...key, sample: pending.sample, accept: true }),
    /stale/
  )
  assert.equal(await f.call('account.center', key), null)
})

test('Work import without a handle opens only the selected managed profile', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Studio' })).active
  const record = { accountName: 'Studio', accountId: 'office', appId: 'dy' }
  f.ports.work = async () => ({
    account: { ...record, appName: 'Douyin', enabled: true, allowedActions: ['get', 'open'] }
  })
  const id = await f.call('work.import', { brand, instance, ...record })
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'Desk' }] })
  f.ports.session = async (_, __, run) =>
    run(async (method, args) => {
      if (method === 'page.open') {
        assert.equal(args.url, url)
        assert.equal(args.accountId, 'office')
        assert(!('sessionGroup' in args))
        return { pageContextId: 'work', accountId: 'office', accountSite: 'own' }
      }
      assert.equal(method, 'agent.work.finish')
      return {}
    })
  assert.equal(
    await f.call('account.open', { brand, id, instance, workId: 'office', center: true }),
    'managed'
  )
})
