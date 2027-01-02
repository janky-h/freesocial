import test from 'node:test'
import assert from 'node:assert/strict'
import { readDouyinVideo } from '../src/features/social/douyinPosts'

test('a reported comment may still be missing after the first reread', async () => {
  const v = { pageContextId: 'p', revision: 'r1', url: 'https://www.douyin.com/video/123' }
  let reads = 0
  const result = await readDouyinVideo(async (_, args) => {
    assert.equal(args.pageContextId, v.pageContextId)
    const comments =
      ++reads === 3 ? [{ author: 'Reader', body: '[赞]', posted: 'Today', remoteId: '' }] : []
    return {
      value: { id: '123', counts: ['5', '1', '2', '1'], comments },
      final: { ...v, revision: 'r' + reads }
    }
  }, v)
  assert.equal(reads, 3)
  assert.equal(result.revision, 'r3')
  assert.deepEqual(
    result.comments.map((c) => c.body),
    ['[赞]']
  )
  assert.equal(result.partial, false)
})
