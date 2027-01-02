import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { doc, fixture } from './support'
import { replyPost } from '../src/features/social/replyDraft'
import { formatApprovalPrompt } from '../src/main/confirm'

async function setup(t: TestContext) {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Drafts' })).active
  const id = randomUUID(),
    postUrl = 'https://www.douyin.com/video/123',
    instance = 'desk'
  const account = (await f.call('account.add', { brand, platform: 'douyin', label: 'Studio' })).id
  await f.call('account.bindBrowser', { brand, id: account, instance })
  const db = f.app.state.db
  const comment = { author: 'Reader', body: '几点开始？', remoteId: '7', posted: 'Today' }
  const feed = 'https://www.douyin.com/user/self?from_tab_name=main'
  const watch = db.prepare(
    "INSERT INTO watches(id,brand,kind,url,account,binding,engine,identity) VALUES(?,?,?,?,?,'binding','codex','model')"
  )
  watch.run(id, brand, 'post', postUrl, account)
  watch.run('feed', brand, 'account', feed, account)
  const sample = db.prepare(
    "INSERT INTO samples(id,watch,at,source,url,revision,instance,engine,metrics,items,partial) VALUES(?,?,?,'dsphere-agent',?,'r',?,'codex','{}',?,0)"
  )
  const update = db.prepare("UPDATE watch_days SET work_id='',captured_comments=? WHERE sample=?")
  sample.run(id, id, 1, postUrl, instance, '[]')
  update.run(JSON.stringify([comment]), id)
  db.prepare(
    "INSERT INTO comments(watch,key,author,body,posted,firstSeen,remote_id) VALUES(?,'id:7',?,?,?,1,'7')"
  ).run(id, comment.author, comment.body, comment.posted)
  const save = (key: string, source: string, topic: string) => {
    sample.run(
      key,
      'feed',
      2,
      feed,
      source,
      JSON.stringify([
        { url: postUrl, topic },
        { url: '/video/456', topic: 'Other post' }
      ])
    )
    update.run('[]', key)
  }
  save('wrong', 'other', 'Wrong browser')
  save('correct', instance, '周六晚八点见')
  const exe = join(f.dir, process.platform === 'win32' ? 'codex.exe' : 'codex')
  writeFileSync(exe, 'fixture')
  f.ports.agentPaths = async () => [exe]
  const request = {
    brand,
    id,
    commentKey: 'id:7',
    engine: 'codex',
    target: { id: account, postUrl, instance, workId: null, author: comment.author, body: comment.body }
  }
  const draft = () => f.call('comment.generateReply', request)
  return { f, db, draft, request }
}

test('local reply generation uses the matching saved post and original comment without a browser or send permission', async (t) => {
  const { f, db, draft } = await setup(t)
  let prompt = ''
  f.ports.approve = async (a) => a.purpose === 'reply-draft' && a.engineKey === 'codex'
  f.ports.planAgent = async (_, agent, input) => {
    assert.equal(agent.id, 'codex')
    prompt = input
    return ' 周六晚八点，欢迎来玩！ '
  }
  assert.equal(await draft(), '周六晚八点，欢迎来玩！')
  assert.match(prompt, /周六晚八点见/)
  assert.match(prompt, /几点开始？/)
  assert.doesNotMatch(prompt, /Wrong browser|Other post|Reader|douyin.com/)
  assert.equal(db.prepare('SELECT seen FROM comments').get()?.seen, 0)
  assert.equal(db.prepare('SELECT count(*) n FROM deliveries').get()?.n, 0)
})

test('LLM generation previews data for the selected model and rejects changed or missing context', async (t) => {
  const { f, request, db, draft } = await setup(t)
  request.engine = await f.call('profile.save', {
    brand: request.brand,
    region: 'custom',
    provider: 'custom',
    protocol: 'chat-completions',
    model: 'draft-model',
    key: '',
    baseUrl: 'http://127.0.0.1:38129/v1'
  })
  const prior = global.fetch
  t.after(() => {
    global.fetch = prior
  })
  let calls = 0
  global.fetch = async (_, init) => {
    calls++
    const body = JSON.parse(String(init?.body))
    assert.equal(body.model, 'draft-model')
    assert.match(body.messages[0].content, /几点开始？/)
    assert.match(body.messages[0].content, /周六晚八点见/)
    return Response.json({ choices: [{ message: { content: '周六晚八点！' } }] })
  }
  await assert.rejects(draft(), /canceled/)
  assert.equal(calls, 0)
  f.ports.approve = async (a) => {
    const prompt = formatApprovalPrompt(a, 'en')
    assert.match(prompt.title, /Generate/)
    assert(prompt.details?.some((row) => row.model === 'draft-model'))
    assert(prompt.details?.some((row) => row.value === request.target.body))
    assert.equal(prompt.preview, '周六晚八点见')
    return true
  }
  assert.equal(await draft(), '周六晚八点！')
  await assert.rejects(
    f.call('comment.generateReply', { ...request, target: { ...request.target, body: 'spoofed' } }),
    /stale/
  )
  db.prepare("DELETE FROM samples WHERE id='correct'").run()
  await assert.rejects(draft(), /reply-context-missing/)
  assert.equal(calls, 1)
})

test('do not send stale data to the engine or use an invalid or stale reply', async (t) => {
  const { f, db, draft } = await setup(t)
  let calls = 0
  f.ports.planAgent = async () => {
    calls++
    return 'x'.repeat(1001)
  }
  f.ports.approve = async () => true
  await assert.rejects(draft(), /reply-draft-invalid/)
  f.ports.approve = async () => {
    db.exec("UPDATE comments SET body='edited'")
    return true
  }
  await assert.rejects(draft(), /stale/)
  assert.equal(calls, 1)
})

test('reply context uses the verified publication revision, never later edits or another binding', async (t) => {
  const {
    f,
    db,
    request: { brand, target }
  } = await setup(t)
  const original = await f.call('brief.save', {
    ...doc(brand),
    title: 'Event',
    body: 'Doors open at 8 pm.'
  })
  await f.call('brief.save', {
    ...doc(brand),
    id: original.id,
    revision: original.revision,
    title: 'Private',
    body: 'Work in progress'
  })
  db.prepare(
    `INSERT INTO deliveries(id,brand,doc,revision,account,binding,engine,identity,instance,due,state,created,mode,reference,evidence)
 VALUES(?,?,?,?,?,'current','codex','model',?,1,'verified',1,'publish',?,'receipt')`
  ).run(randomUUID(), brand, original.id, original.revision, target.id, target.instance, target.postUrl)
  const lookup = (binding: string) =>
    replyPost(
      f.app.state,
      brand,
      target.id,
      target.instance,
      {
        origin: 'https://www.douyin.com',
        channel: 'douyin',
        handle: 'Studio',
        profile: '/user/self',
        url: target.postUrl
      },
      binding
    )
  assert.deepEqual(lookup('current'), { source: 'published', text: 'Event\n\nDoors open at 8 pm.' })
  assert.deepEqual(lookup('other'), { source: 'listing', text: '周六晚八点见' })
})
