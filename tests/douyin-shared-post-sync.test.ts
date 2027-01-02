import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { centerPreset } from '../src/shared/accountCenter'
import { JSDOM } from 'jsdom'
import { fixture } from './support'

test('shared Douyin post sync verifies the live self ID before opening the listing or a post', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Studio' })).active
  const instance = 'desk'
  async function bind(label: string) {
    const { id } = await f.call('account.add', { brand, platform: 'douyin', label })
    await f.call('account.bindBrowser', { brand, id, instance })
    return { brand, id, instance, workId: null }
  }
  const selected = await bind('North')
  const second = await bind('South')
  const exe = join(f.dir, process.platform === 'win32' ? 'codex.exe' : 'codex')
  writeFileSync(exe, 'fixture')
  f.ports.agentPaths = async () => [exe]
  f.ports.planAgent = async (_signal, _launch, prompt) =>
    JSON.stringify({ choice: prompt.includes('"choices":["open"') ? 'open' : 'collect' })
  f.ports.approve = async (a) => a.purpose === 'sync'
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'Desk' }] })
  const center = centerPreset('douyin')
  const post = 'https://www.douyin.com/video/123456'
  const opened: string[] = []
  let state = 'signed-in'
  let identity = '抖音号： north_1'
  f.ports.session = async (_, browser, run) => {
    assert.equal(browser, instance)
    let url = ''
    return run(async (method, args) => {
      if (method === 'browser.sessions.list')
        return { sessions: [{ session: { kind: 'default' }, sites: [{ site: 'douyin.com', state }] }] }
      if (method === 'page.open') {
        url = String(args.url)
        opened.push(url)
        if (url === center) assert.equal(args.sessionGroup, 'default')
      }
      const page = { pageContextId: 'one', revision: 'r1', url }
      if (method === 'page.open') return page
      const caption = identity.startsWith('作品') ? identity : ''
      const labels = caption
        ? ''
        : identity
            .split(' 抖音号')
            .map((s, i) => '<span>' + (i ? '抖音号' : '') + s + '</span>')
            .join('')
      const html =
        url === center
          ? `<nav>作品 45</nav><div data-e2e="user-detail"><div data-e2e="user-info"><h1>Public name</h1>
           <p>粉丝 25</p><span hidden>抖音号： north_1</span>${labels}</div>
           <a href="/video/11111">Liked</a>
           <div data-e2e="user-post-list"><a href="/video/123456"><p>News ${caption}</p><span>91</span></a></div></div>`
          : `<div data-e2e="video-detail"><div data-e2e="player-container" class="video_123456">
           <div data-e2e="video-player-digg">12</div><div data-e2e="feed-comment-icon">1</div></div>
           <div data-e2e="detail-video-info" data-e2e-aweme-id="123456"></div>
           <div data-e2e="comment-list"><div data-e2e="comment-item"><div class="comment-item-info-wrap">
           <span data-click-from="title">Reader</span></div><div>Thanks</div><div>Today</div>
           <div class="comment-item-stats-container">1</div></div></div></div>`
      if (method === 'page.script') {
        const dom = new JSDOM(html)
        const value = await Function(
          'page',
          'input',
          'return (async()=>{' + args.source + '})()'
        )({ dom: () => dom.window.document }, args.input)
        return { value, final: page }
      }
      if (method === 'page.observe')
        return { ...page, dom: { content: html.slice(0, 240), truncated: true } }
      return {}
    })
  }
  const sync = (account = selected, postUrl?: string) =>
    f.call('posts.sync', { ...account, requestId: randomUUID(), engine: 'codex', postUrl })
  const sample = await f.call('account.profileRefresh', selected)
  const key = { brand, id: selected.id }
  await f.call('account.profileReview', { ...key, sample: sample.sample, accept: true })
  opened.length = 0
  await assert.rejects(sync(second), /douyin-profile-required/)
  state = 'sign-in-required'
  await assert.rejects(sync(), /needs-auth/)
  assert.deepEqual(opened, [])
  state = 'signed-in'
  identity = '抖音号： south_2'
  await assert.rejects(sync(), /douyin-account-mismatch/)
  identity = '抖音号： north_1 抖音号： south_2'
  await assert.rejects(sync(), /douyin-id-unavailable/)
  identity = ''
  await assert.rejects(sync(), /douyin-id-unavailable/)
  identity = '作品 4 抖音号： north_1'
  await assert.rejects(sync(), /douyin-id-unavailable/)
  assert.deepEqual(opened.splice(0), [center, center, center, center])
  assert.deepEqual(await f.call('social.posts', { brand }), [])
  identity = '抖音号： north_1'
  const result = await sync()
  assert.deepEqual([result.synced, result.readings, result.comments], [1, 1, 1])
  assert.deepEqual(opened.splice(0), [center, post])
  f.restart()
  const [saved] = await f.call('social.posts', { brand })
  assert.equal(saved.account, selected.id)
  assert.equal(saved.listingViews, '91')
  assert.equal(saved.listingLikes, null)
  assert.deepEqual(saved.metrics, { likes: 12, comments: 1 })
  const [comment] = await f.call('social.postComments', { ...selected, postUrl: post })
  assert.equal(comment.body, 'Thanks')
  assert.equal(
    f.app.state.db
      .prepare('SELECT count(*) n FROM watch_days WHERE json_array_length(captured_comments)=1')
      .get()?.n,
    1
  )
  identity = '抖音号： south_2'
  await assert.rejects(sync(selected, post), /douyin-account-mismatch/)
  assert.deepEqual(opened, [center])
  assert.deepEqual(await f.call('account.center', key), sample)
  assert.equal(f.app.state.db.prepare('SELECT count(*) n FROM account_profiles').get()?.n, 1)
})
