import test from 'node:test'
import assert from 'node:assert/strict'
import { monitor } from '../src/features/social/monitor'

test('a settled Douyin page can still lack the player in the first short observation', async () => {
  const url = 'https://www.douyin.com/video/123'
  const page = { pageContextId: 'one', revision: 'r1', url }
  let opens = 0,
    reads = 0
  const result = await monitor(
    {
      site: {
        channel: 'douyin',
        origin: 'https://www.douyin.com',
        url,
        handle: 'north',
        profile: '/user/self'
      },
      decide: async (_, choices) => choices[0],
      run: async (method) => {
        if (method === 'page.open') opens++
        if (method === 'page.observe')
          return { ...page, dom: { content: '<main>加载中</main>', truncated: false } }
        if (method === 'page.script')
          return {
            value:
              ++reads === 1
                ? null
                : {
                    id: '123',
                    counts: ['4', '1', '收藏', '分享'],
                    comments: [{ author: 'Reader', body: 'Nice', posted: 'Today', remoteId: '' }]
                  },
            final: { ...page, revision: 'r' + reads }
          }
        return page
      }
    },
    'post'
  )
  assert.equal(opens, 1)
  assert.equal(reads, 2)
  assert.deepEqual(result.metrics, { likes: 4, comments: 1 })
})
