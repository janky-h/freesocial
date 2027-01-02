import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readDouyinVideo } from '../src/features/social/douyinPosts'
import type { Invoke } from '../src/features/social/ports'

test('a late comment is read in the same video tab and retains its author, body and ID', async () => {
  const v = { pageContextId: 'p', revision: 'r1', url: 'https://www.douyin.com/video/123' }
  let reads = 0
  const run: Invoke = async (method, args) => {
    assert.equal(method, 'page.script')
    assert.equal(args.pageContextId, v.pageContextId)
    const comments =
      reads++ === 0 ? [] : [{ author: 'Reader', body: 'Nice post', posted: 'Today', remoteId: '1' }]
    return {
      value: { id: '123', counts: ['2', '1', '收藏', '分享'], comments },
      final: { ...v, revision: 'r' + reads }
    }
  }
  const result = await readDouyinVideo(run, v)
  assert.equal(reads, 2)
  assert.equal(result.revision, 'r2')
  assert.deepEqual(result.comments, [
    { author: 'Reader', body: 'Nice post', posted: 'Today', remoteId: '1' }
  ])
  assert.deepEqual(result.metrics, { comments: 1, likes: 2 })
})
