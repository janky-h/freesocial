import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { commands } from '../src/main/runtime/composition'
import { fixture } from './support'

test('post batches have their own bounded deadline without changing other operations', () => {
  assert.equal(commands['posts.sync'].timeoutMs, 1_800_000)
  assert.equal(commands['content.chatSend'].timeoutMs, 600_000)
  assert.equal(commands['social.posts'].timeoutMs, 300_000)
})

test('a missing article does not prevent other daily post snapshots or duplicate inbox entries', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Journal' })).active
  const { id } = await f.call('account.add', {
    brand,
    platform: 'weixin-official',
    label: 'North Coast'
  })
  const instance = 'desk'
  await f.call('account.bindBrowser', { brand, id, instance })
  const exe = join(f.dir, process.platform === 'win32' ? 'codex.exe' : 'codex')
  writeFileSync(exe, 'fixture')
  f.ports.agentPaths = async () => [exe]
  f.ports.planAgent = async (_signal, _launch, prompt) =>
    JSON.stringify({ choice: prompt.includes('"choices":["open"') ? 'open' : 'collect' })
  f.ports.approve = async (a) => a.purpose === 'sync'
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'Desk' }] })
  const feed = 'https://mp.weixin.qq.com/'
  const posts = ['north', 'missing', 'south'].map((key) => feed + 's/' + key)
  const opened: string[] = []
  let reads = 18
  f.ports.session = async (_signal, _instance, run) => {
    let url = ''
    return run(async (method, args) => {
      if (method === 'browser.sessions.list') return { status: 'signed-in' }
      if (method === 'page.open') {
        url = String(args.url)
        opened.push(url)
      }
      const page = { url, pageContextId: 'tab', revision: 'r1', authentication: { status: 'no-wall' } }
      if (method === 'page.open') return page
      if (method === 'page.observe') {
        if (url === feed)
          return { ...page, semanticText: '文章管理', dom: { content: '<a href="/s/north">News</a>' } }
        if (url === posts[1]) return { ...page, dom: { content: '<main>Unavailable</main>' } }
        return {
          ...page,
          dom: {
            content: `<div id="js_article"><a id="js_name">North Coast</a><span id="readNum3">${reads}</span><b>0 likes</b><b>1 comment</b></div><div class="comment-content">Hello</div>`
          }
        }
      }
      if (method === 'page.find') return { matches: [{ target: { id: 'row' } }], revision: 'r1' }
      if (method === 'wizard.collect')
        return {
          outcome: 'completed',
          rows:
            url === feed
              ? posts.map((URL, i) => ({ Title: 'Report ' + i, URL }))
              : [{ Id: 'comment', Author: 'Reader', Comment: 'Hello', Time: 'Today' }]
        }
      return {}
    })
  }
  const request = () => ({ brand, id, instance, workId: null, requestId: randomUUID(), engine: 'codex' })
  const first = await f.call('posts.sync', request())
  assert.deepEqual(opened, [feed, ...posts])
  assert.equal(first.readings, 2)
  assert.equal(first.comments, 2)
  assert.deepEqual(first.unavailable, [posts[1]])
  assert(first.partial)
  const watch = (await f.call('social.list', { brand })).watches.find((w) => w.url === posts[0])!
  await f.call('comment.seen', { brand, id: watch.id, key: watch.comments[0].key })
  reads = 29
  await f.call('posts.sync', { ...request(), postUrl: posts[0] })
  assert.deepEqual(opened, [feed, ...posts, posts[0]])
  f.restart()
  const current = (await f.call('social.list', { brand })).watches.find((w) => w.id === watch.id)!
  assert.equal(current.comments.length, 1)
  assert(current.comments[0].seen)
  assert.equal(current.history.length, 2)
  const selected = { brand, id, instance, workId: null, postUrl: posts[0] }
  const comments = await f.call('social.postComments', selected)
  assert.equal(comments.length, 1)
  assert.equal(comments[0].body, 'Hello')
  assert.equal(comments[0].seen, true)
  await assert.rejects(f.call('social.postComments', { ...selected, instance: 'other' }), /stale/)
  assert.deepEqual(await f.call('social.postComments', { ...selected, postUrl: posts[1] }), [])
  const rows = await f.call('social.posts', { brand })
  assert.equal(rows.find((p) => p.url === posts[0])?.metrics.reads, 29)
  assert.equal(rows.find((p) => p.url === posts[1])?.observedAt, null)
  assert.equal(rows.find((p) => p.url === posts[2])?.metrics.likes, 0)
})
