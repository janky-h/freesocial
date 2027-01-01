import { test } from 'node:test'
import assert from 'node:assert/strict'
import { channelFor, channels, channelProblem } from '../src/shared/channels'
import { workPlatform } from '../src/shared/catalog'
import { siteFor, type Link } from '../src/features/social'
import {
  monitor,
  postPath,
  publish,
  verify,
  type PageTask,
  type Site
} from '../src/features/social/browser'

const link = (platform: string): Link => ({
  platform,
  handle: '@bay',
  accountId: 'owned',
  label: 'Bay',
  instance: 'browser',
  token: 'bound',
  appId: 'site',
  baseName: 'Bay',
  pending: null
})
const routes: Record<string, string> = {
  douyin: '/video/548',
  tiktok: '/@bay/video/31',
  facebook: '/bay/posts/755',
  xiaohongshu: '/explore/cafe98',
  'weixin-official': '/s/abc82'
}
function post(id: string) {
  const site = siteFor(link(id))
  return { ...site, url: site.origin + routes[id] }
}
function read(
  site: Site,
  content: string,
  semanticText = '',
  rows: unknown[] = [],
  observed = site.url
) {
  const calls: string[] = []
  const task: PageTask = {
    site,
    decide: async (_, choices, evidence) => {
      assert(!JSON.stringify(evidence).includes('private-value'))
      return choices[0]
    },
    run: async (method, args) => {
      calls.push(method)
      if (method === 'page.open' || method === 'page.observe')
        return {
          pageContextId: 'p',
          accountId: 'owned',
          accountSite: 'own',
          url: observed,
          revision: 'v',
          dom: { content },
          semanticText
        }
      if (method === 'page.find') return { revision: 'v', matches: [{ target: { id: 'row' } }] }
      if (method === 'wizard.collect') {
        assert.equal(args.maxRecords, 20)
        return { outcome: 'completed', rows }
      }
      if (method === 'page.action') assert.fail('no interactions allowed')
      return {}
    }
  }
  return { task, calls }
}

test('channel policy validates media, note, article and identity requirements', () => {
  assert.equal(Object.keys(channels).length, 7)
  assert.equal(channelFor('constructor'), undefined)
  assert.equal(workPlatform('WeChat Official Accounts')?.id, 'weixin-official')
  assert.equal(workPlatform('REDnote')?.id, 'xiaohongshu')
  assert.equal(workPlatform('Twitter')?.id, 'x')
  for (const key of ['douyin', 'tiktok']) {
    assert.equal(channelProblem(channels[key], 'Body', '', ['image/png']), 'video')
    assert.equal(channelProblem(channels[key], 'Body', '', ['video/mp4']), null)
  }
  assert.equal(channelProblem(channels.xiaohongshu, 'a', '新'.repeat(21), ['image/png']), 'title')
  assert.equal(channelProblem(channels.xiaohongshu, 'a', '新', Array(10).fill('image/jpeg')), 'photos')
  assert.equal(channelProblem(channels['weixin-official'], 'a', '新', []), 'cover')
  assert.equal(channelProblem(channels.facebook, 'a', '', ['video/mp4', 'image/png']), 'optional')
  assert.equal(channelProblem(channels.facebook, 'a', '', []), null)
  assert.throws(() => siteFor({ ...link('douyin'), handle: 'bad?secret=true' }))
})
test('manual destinations cannot reach a browser through the production registry or task', async () => {
  for (const id of ['x', 'linkedin']) {
    assert.throws(() => siteFor(link(id)), /unsupported/)
    const c = channels[id]
    const { task, calls } = read(
      {
        channel: id,
        origin: c.origin,
        url: c.compose,
        accountId: 'owned',
        profile: c.profile + 'bay',
        handle: 'bay'
      },
      ''
    )
    await assert.rejects(
      publish(task, 'x', async () => 'key'),
      /unsupported/
    )
    await assert.rejects(monitor(task, 'post'), /unsupported/)
    task.site.url = c.origin + c.trend
    await assert.rejects(monitor(task, 'trend'), /unsupported/)
    assert.deepEqual(calls, [])
  }
})
for (const id of Object.keys(routes))
  test(
    id + ' verifies author and canonical URL, rejects foreign pages and unsupported lists',
    async () => {
      const site = post(id)
      assert(postPath(site, site.url))
      for (const url of [
        site.url + '?secret=bad',
        site.url + '#bad',
        site.url.replace('https://', 'https://bad@'),
        site.url.replace(site.origin, 'https://different.example')
      ])
        assert(!postPath(site, url))
      if (id === 'facebook' || id === 'tiktok') assert(!postPath(site, site.url.replace('bay', 'other')))
      const content =
        '<article><a href="' +
        site.profile +
        '">Author</a><h1>旅程</h1><p>晨光</p><p>0 comments</p><p>10 reactions</p></article>'
      const { task, calls } = read(site, content)
      assert.equal((await verify(task, '晨光', 0, '旅程')).url, site.url)
      assert.deepEqual((await monitor(task, 'post')).metrics, { comments: 0, reactions: 10 })
      assert(!calls.includes('wizard.collect'))
      await assert.rejects(verify(task, '晨光', 0, 'Different title'), /denied/)
      await assert.rejects(verify(read(site, content.replace('bay', 'other')).task, '晨光'), /denied/)
      await assert.rejects(
        verify(read(site, content, '', [], 'https://other.example').task, '晨光'),
        /denied/
      )
      const trend = { ...site, url: site.origin + channels[id].trend }
      await assert.rejects(
        monitor(read(trend, '<main><a href="/search/x">Sponsored</a></main>').task, 'trend'),
        /unsupported/
      )
    }
  )
test('localized engagement reads keep rounded counts out of exact thresholds and save wizard fields', async () => {
  const site = post('douyin')
  const root =
    '<main id="video-detail"><a href="/user/bay">Author</a><span data-e2e="like-count">1.2万</span><b>播放量：23,000</b><p>评论 1</p><div>0 收藏</div><span class="comment-text">值得收藏</span></main>'
  const { task, calls } = read(site, root, '评论', [{ 作者: '西', 评论: '值得收藏', 时间: '今天' }])
  const sample = await monitor(task, 'post')
  assert.deepEqual(sample.display, { likes: '1.2万' })
  assert.deepEqual(sample.metrics, { views: 23000, comments: 1, saves: 0 })
  assert.deepEqual(sample.comments, [{ author: '西', body: '值得收藏', posted: '今天' }])
  assert.equal(sample.partial, false)
  assert.equal(calls.filter((v) => v === 'wizard.collect').length, 1)
})
test('Weixin console accepts only the known landing page and keeps private routing out of decisions', async () => {
  const site = siteFor(link('weixin-official'))
  const { task } = read(
    site,
    '<h2>热门话题</h2>',
    '话题热度 海上日出100',
    [{ 话题: '海上日出', 热度: 100 }],
    site.origin + '/cgi-bin/home?token=private-value'
  )
  assert.deepEqual((await monitor(task, 'trend')).items, [{ topic: '海上日出', volume: '100' }])
  await assert.rejects(
    monitor(read(site, '<h2>热门话题</h2>', '', [], site.origin + '/cgi-bin/login').task, 'trend'),
    /denied/
  )
})
test('Xiaohongshu verifies an observed permalink in a new read-only task after one submit', async () => {
  const site = siteFor(link('xiaohongshu')),
    dest = post('xiaohongshu')
  const steps: string[] = []
  let url = '',
    submitted = false,
    revision = 0,
    opened = false
  const task: PageTask = {
    site,
    decide: async (_, choices) => {
      steps.push(choices[0])
      return choices[0]
    },
    run: async (method, args, key) => {
      if (method === 'page.open') url = String(args.url)
      if (method === 'page.open' || method === 'page.observe') {
        const content =
          url === dest.url
            ? '<article><a href="/user/profile/bay">作者</a><img><h1>晨光</h1><p>渡轮</p></article>'
            : submitted
              ? '<a href="' + dest.url + '">查看笔记</a>'
              : '<nav><span>@bay</span></nav><form><textarea></textarea><span>公开</span></form>'
        const added = opened
          ? [
              { id: 'u', label: '上传图片', capabilities: ['upload-file'] },
              { id: 't', role: 'textbox', state: 'empty', label: '标题' },
              { id: 'b', role: 'textbox', state: 'empty', label: '笔记正文' },
              { id: 's', role: 'button', label: '发布笔记' }
            ]
          : [{ id: 'o', role: 'tab', label: '上传图文' }]
        return {
          url,
          revision: String(revision),
          accountId: 'owned',
          accountSite: 'own',
          pageContextId: 'p',
          dom: { content },
          targets: { added }
        }
      }
      if (method === 'page.action') {
        assert.equal(args.expectedRevision, String(revision))
        if (args.targetId === 'o') opened = true
        if (args.targetId === 's') {
          assert.equal(key, 'single')
          assert(!submitted)
          submitted = true
        }
        if (args.targetId === 'u') assert.equal(args.uploadId, 'upload')
        if (args.targetId === 't') assert.equal(args.text, '晨光')
        if (args.targetId === 'b') assert.equal(args.text, '渡轮')
        return { revision: String(++revision), success: true, contentVerified: true }
      }
      return {}
    }
  }
  const receipt = await publish(
    task,
    '渡轮',
    async () => 'single',
    async () => ['upload'],
    ['image/png'],
    '晨光'
  )
  assert.equal(receipt.url, dest.url)
  assert.deepEqual(steps, ['open', 'start', 'attach', 'title', 'compose', 'submit', 'open'])
})
test('replies, quotes and mentions do not prove original authorship', async () => {
  const site = post('douyin')
  const other = '<a href="/user/another">Other</a>'
  const owner = '<a href="/user/bay">Bay</a>'
  for (const mention of [
    owner,
    '<article>' + owner + '</article>',
    '<blockquote>' + owner + '</blockquote>'
  ]) {
    const { task } = read(site, '<article>' + other + mention + '<p>0 comments</p></article>')
    await assert.rejects(monitor(task, 'post'), /denied/)
  }
  const { task } = read(
    site,
    '<article>' +
      owner +
      '<p>0 comments</p><p>5 likes</p><article>' +
      other +
      '<p>100 likes</p></article></article>'
  )
  assert.deepEqual((await monitor(task, 'post')).metrics, { likes: 5, comments: 0 })
})
