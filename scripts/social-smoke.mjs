import { fixtureSite } from './social-fixture.mjs'
import assert from 'node:assert/strict'
import { detect, browserSession, closeConnector } from '../src/features/setup/connector.ts'
import { publish, monitor, verify } from '../src/features/social/browser.ts'
import { planner } from '../src/features/social/engine.ts'
const s = AbortSignal.timeout(245000),
  site = await fixtureSite(),
  b = await detect(s)
const body = 'Crossing the bay at dawn'
try {
  if (b.instances.length !== 1) throw Error('Requires one connected browser')
  const decide = () =>
    planner({
      ask: async (text) => {
        const { purpose, choices } = JSON.parse(text.slice(text.indexOf('{"purpose"')))
        console.log(purpose)
        return JSON.stringify({ choice: choices[0] })
      }
    })
  const base = { origin: site.origin, profile: '/@ferry', handle: '@ferry' }
  const run = (path, fn) =>
    browserSession(s, b.instances[0].id, (invoke) =>
      fn({ site: { ...base, url: site.origin + path }, run: invoke, decide: decide() })
    )
  const result = await run('/', (p) => publish(p, body, async () => 'fixture-' + crypto.randomUUID()))
  assert.equal(site.count(), 1)
  assert.equal(result.url, site.origin + '/@ferry/12345')
  console.log('PASS single local submission')
  assert.equal((await run('/@ferry/12345', (p) => verify(p, body))).url, result.url)
  const trends = await run('/explore', (p) => monitor(p, 'trend'))
  console.log('trend rows', trends.items.length)
  assert.equal(trends.items[0].topic, 'Morning ferry')
  const post = await run('/@ferry/12345', (p) => monitor(p, 'post'))
  assert.equal(post.metrics.reads, 120)
  assert.equal(post.metrics.likes, 0)
  assert.equal(post.comments[0].author, 'Ada')
  assert.equal(site.count(), 1)
  console.log('PASS verified post, metrics, comments and trends in DSphere')
} finally {
  site.close()
  await closeConnector()
}
