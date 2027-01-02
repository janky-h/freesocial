import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { readDouyinVideo } from '../src/features/social/douyinPosts'
import type { Invoke } from '../src/features/social/ports'

test('Douyin canonical video reads only its own numeric controls and scoped comments', async () => {
  const html = `<div data-e2e="video-detail"><div data-e2e="player-container" class="video_123">
    <div data-e2e="video-player-digg">13</div><div data-e2e="feed-comment-icon">1</div>
    <div data-e2e="video-player-collect">6</div><div data-e2e="video-player-share">分享</div>
    </div><div data-e2e="detail-video-info" data-e2e-aweme-id="123"></div>
    <div data-e2e="comment-list"><div data-e2e="comment-item">
    <div class="comment-item-info-wrap"><span data-click-from="title">Reader</span>
    <div data-e2e="video-comment-more"><span id="tooltip_1234"></span></div></div>
    <div>Hello</div><div>昨天·上海</div><div class="comment-item-stats-container">1</div></div></div></div>
    <div data-e2e="video-player-digg">99</div>`
  const view = { url: 'https://www.douyin.com/video/123', revision: 'r1', pageContextId: 'x' }
  const run: Invoke = async (_, args) => {
    const dom = new JSDOM(html)
    const value = await Function(
      'page',
      'return (async()=>{' + args.source + '})()'
    )({ dom: () => dom.window.document })
    return { value, final: view }
  }
  const saved = await readDouyinVideo(run, view)
  assert.deepEqual(saved.metrics, { likes: 13, comments: 1, saves: 6 })
  assert.deepEqual(saved.comments, [
    { remoteId: '1234', author: 'Reader', body: 'Hello', posted: '昨天' }
  ])
  await assert.rejects(
    readDouyinVideo(run, { ...view, url: 'https://www.douyin.com/video/124' }),
    /denied/
  )
})
