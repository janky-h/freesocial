import test from 'node:test'
import assert from 'node:assert/strict'
import { replyToPost } from '../src/features/social/browser'

test('Douyin sends Enter to the scoped editor via the DSphere press-key action', async () => {
  const url = 'https://www.douyin.com/video/123'
  const page = { pageContextId: 'p', revision: 'r1', url }
  const sends: string[] = []
  await replyToPost(
    {
      site: {
        url,
        origin: 'https://www.douyin.com',
        profile: '/user/self',
        handle: 'Studio',
        channel: 'douyin'
      },
      decide: async (_, choices) => choices[0],
      run: async (method, args, key) => {
        if (method !== 'page.script') return page
        const stage = (args.input as { stage: string }).stage
        if (stage === 'send') {
          assert.match(String(args.source), /page\.act\(editor,'press-key',\{key:'Enter'\}\)/)
          sends.push(key!)
        }
        return {
          value: { open: 'opened', input: 'typed', send: 'submitted', verify: 'verified' }[stage],
          final: page
        }
      }
    },
    'Thanks',
    async () => 'approved-1',
    { author: 'Reader', body: 'Hello', sender: 'Studio', remoteId: '22' }
  )
  assert.deepEqual(sends, ['approved-1'])
})
