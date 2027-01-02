import test from 'node:test'
import assert from 'node:assert/strict'
import { readDouyinVideo } from '../src/features/social/douyinPosts'

test('an identified video with all four unnumbered controls yields a partial reading, never zeros', async () => {
  const v = { url: 'https://www.douyin.com/video/123', revision: 'r1', pageContextId: 'x' }
  const read = (counts: string[]) =>
    readDouyinVideo(async () => ({ value: { id: '123', counts, comments: [] }, final: v }), v)
  const sample = await read(['赞', '抢首评', '收藏', '分享'])
  assert.equal(sample.partial, true)
  assert.deepEqual(sample.metrics, {})
  assert.deepEqual(sample.comments, [])
  await assert.rejects(read(['', '', '', '']), /unsupported/)
})
