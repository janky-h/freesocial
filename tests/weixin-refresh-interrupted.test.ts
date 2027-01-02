import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { Issue } from '../src/main/runtime/core/storage'
import { fixture } from './support'

test('a lost article task cannot erase a verified Weixin listing reading or replay the open', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Press' })).active
  const { id } = await f.call('account.add', { brand, platform: 'weixin-official', label: 'Journal' })
  const instance = 'desk'
  await f.call('account.bindBrowser', { brand, id, instance })
  const exe = join(f.dir, process.platform === 'win32' ? 'codex.exe' : 'codex')
  writeFileSync(exe, 'fixture')
  f.ports.agentPaths = async () => [exe]
  f.ports.planAgent = async (_signal, _launch, prompt) =>
    JSON.stringify({ choice: prompt.includes('"choices":["open"') ? 'open' : 'collect' })
  f.ports.approve = async (a) => a.purpose === 'sync'
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'Desk' }] })
  const feed = 'https://mp.weixin.qq.com/',
    postUrl = feed + 's/journal'
  const opened: string[] = []
  let likes = '30'
  f.ports.session = async (_signal, _instance, run) =>
    run(async (method, args) => {
      if (method === 'browser.sessions.list') return { status: 'signed-in' }
      if (method === 'page.open') {
        opened.push(String(args.url))
        if (args.url === postUrl) throw new Issue(likes === '30' ? 'unsupported' : 'page-open-unknown')
        return { url: feed, pageContextId: 'desk', revision: 'one' }
      }
      if (method === 'page.observe')
        return {
          url: feed,
          pageContextId: 'desk',
          revision: 'one',
          dom: { content: '<a href="/s/journal">Current article</a>' }
        }
      if (method === 'page.find') return { revision: 'one', matches: [{ target: { id: 'row' } }] }
      if (method === 'wizard.collect')
        return { outcome: 'completed', rows: [{ Title: 'Current article', URL: postUrl, Likes: likes }] }
      return {}
    })
  const request = () => ({ brand, id, instance, workId: null, engine: 'codex', requestId: randomUUID() })
  await f.call('posts.sync', request())
  opened.length = 0
  likes = '31'
  const result = await f.call('posts.sync', { ...request(), postUrl })
  assert.deepEqual(opened, [feed, postUrl])
  assert.equal(result.listingLikes, '31')
  assert.equal(result.partial, true)
  assert.equal(result.readings, 0)
  f.restart()
  const [post] = await f.call('social.posts', { brand })
  assert.equal(post.listingLikes, '31')
  assert.equal(post.observedAt, null)
})
