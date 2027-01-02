import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { readDouyinVideo } from '../src/features/social/douyinPosts'
import type { Invoke } from '../src/features/social/ports'

test('Douyin retains image emoji in visible order, including emoji-only comments', async () => {
  const row = (body: string) => `<div data-e2e="comment-item">
    <div class="comment-item-info-wrap"><span data-click-from="title">Reader</span></div>
    <div><span>${body}</span></div><div>今天·上海</div>
    <div class="comment-item-stats-container"><img alt="[unrelated]"></div></div>`
  const { document } = new JSDOM(`<div data-e2e="video-detail">
    <div data-e2e="player-container" class="video_123"><div data-e2e="feed-comment-icon">2</div></div>
    <div data-e2e="detail-video-info" data-e2e-aweme-id="123"></div>
    <div data-e2e="comment-list">${row('<img alt="[赞]"><img alt="[赞]">')}${row('好<img alt="[赞]">看')}</div></div>`)
    .window
  const v = { url: 'https://www.douyin.com/video/123', revision: 'r1', pageContextId: 'x' }
  const run: Invoke = async (_, args) => ({
    value: await Function('page', 'return (async()=>{' + args.source + '})()')({ dom: () => document }),
    final: v
  })
  assert.deepEqual(
    (await readDouyinVideo(run, v)).comments.map((c) => c.body),
    ['[赞][赞]', '好[赞]看']
  )
})
