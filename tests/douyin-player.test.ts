import { test } from 'node:test'
import assert from 'node:assert/strict'
import { playerSample } from '../src/features/social/douyin'
const url = 'https://www.douyin.com/jingxuan?modal_id=1234'
const player =
  '<div class="basePlayerContainer modalPlayer"><div data-e2e="video-player-digg"><div>1.2万</div></div><div data-e2e="feed-comment-icon"><div>35</div></div><div data-e2e="video-player-collect">0</div><div data-e2e="video-player-share">分享</div><div data-e2e="video-info" data-e2e-aweme-id="1234"></div></div>'
test('Douyin public player requires the active post identifier and preserves missing and rounded counters', () => {
  const sample = playerSample(url, player)
  assert.deepEqual(sample.metrics, { comments: 35, saves: 0 })
  assert.deepEqual(sample.display, { likes: '1.2万' })
  for (const changed of [
    url.replace('1234', '999'),
    url + '&token=private',
    url.replace('douyin.com', 'example.org')
  ])
    assert.throws(() => playerSample(changed, player))
  assert.throws(() => playerSample(url, player + player))
})
