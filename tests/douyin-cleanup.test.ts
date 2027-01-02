import test from 'node:test'
import assert from 'node:assert/strict'
import { Issue } from '../src/main/runtime/core/storage'
import { task } from '../src/features/social/page'

test('a verified Douyin post remains available after a failed tab cleanup without replay', async () => {
  const url = 'https://www.douyin.com/video/123'
  const site = {
    channel: 'douyin',
    origin: 'https://www.douyin.com',
    url,
    profile: '/user/self',
    handle: 'journal'
  }
  let opens = 0,
    finishes = 0
  const reading = await task(
    {
      site,
      decide: async (_, choices) => choices[0],
      run: async (method) => {
        if (method === 'page.open') opens++
        if (method === 'agent.work.finish') {
          finishes++
          throw new Issue('connection')
        }
        return { pageContextId: 'one', url, revision: 'r1' }
      }
    },
    'post',
    async (_, read) => (await read()).revision
  )
  assert.equal(reading, 'r1')
  assert.equal(opens, 1)
  assert.equal(finishes, 1)
})
