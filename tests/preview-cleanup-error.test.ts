import { test } from 'node:test'
import assert from 'node:assert/strict'
import { task } from '../src/features/social/page'
import { Issue } from '../src/main/runtime/core/storage'
test('cleanup cannot replace a post read failure with a generic connection error', async () => {
  const site = {
    url: 'https://example.com/profile/post/123',
    origin: 'https://example.com',
    profile: '/profile',
    handle: 'journal'
  }
  let finished = false
  await assert.rejects(
    task(
      {
        site,
        decide: async (_, choices) => choices[0],
        run: async (method) => {
          if (method === 'page.open') return { pageContextId: 'tab', revision: 'r1', url: site.url }
          if (method === 'agent.work.finish') {
            finished = true
            throw new Issue('connection')
          }
          return {}
        }
      },
      'post',
      async () => {
        throw new Issue('unsupported')
      }
    ),
    /unsupported/
  )
  assert.equal(finished, true)
})
