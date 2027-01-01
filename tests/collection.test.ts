import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monitor, type PageTask } from '../src/features/social/browser'

test('a hidden repeated table uses a real sample to anchor the wizard and settles owned work before closing', async () => {
  const calls: string[] = []
  let stopped = false
  const site = {
    origin: 'https://mastodon.social',
    url: 'https://mastodon.social/explore',
    profile: '/@demo',
    handle: 'demo'
  }
  const task: PageTask = {
    site,
    decide: async (_, opts) => opts[0],
    run: async (method, args) => {
      calls.push(method)
      if (method === 'page.open' || method === 'page.observe') {
        if (method === 'page.open') assert.equal(args.recording, 'continue-without-recording')
        return {
          url: site.url,
          pageContextId: 'page',
          revision: 'rev',
          semanticText: 'Trending TopicVolume Morning ferry800',
          dom: { content: '<main><h1>Trending</h1></main>' }
        }
      }
      if (method === 'page.find') {
        assert.equal(args.query, 'Mornin')
        return { revision: 'found', matches: [{ target: { id: 'topic' } }] }
      }
      if (method === 'wizard.collect') {
        assert.deepEqual(args.region, {
          pageContextId: 'page',
          targetId: 'topic',
          targetRevision: 'found'
        })
        return stopped
          ? { outcome: 'stopped', wizardId: 'choice' }
          : { outcome: 'completed', rows: [{ Topic: 'Real sample', Volume: '0' }] }
      }
      if (method === 'wizard.cancel') assert.equal(args.wizardId, 'choice')
      return {}
    }
  }
  const result = await monitor(task, 'trend')
  assert.deepEqual(result.items, [{ topic: 'Real sample', volume: '0' }])
  stopped = true
  await assert.rejects(monitor(task, 'trend'), /connection/)
  assert(calls.includes('wizard.cancel'))
  assert.equal(calls.at(-1), 'agent.work.finish')
  assert(!calls.includes('page.action'))
})
