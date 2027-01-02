import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseCodexJsonl, runAgent, type AgentArtifact } from '../src/features/setup/launch'
import { fixture } from './support'

// Valid 1x1 PNG bytes
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

test('parseCodexJsonl extracts thread_id and final_answer while ignoring commentary', () => {
  const jsonl = [
    JSON.stringify({ type: 'thread.started', thread_id: '01a2d3c7-72da-78c0-87d4-59ab64aea021' }),
    JSON.stringify({ type: 'turn.started' }),
    JSON.stringify({
      type: 'item.completed',
      item: { id: 'item_0', type: 'agent_message', text: 'Working on it...', phase: 'commentary' }
    }),
    JSON.stringify({
      type: 'item.completed',
      item: { id: 'item_1', type: 'agent_message', text: 'Created poster.', phase: 'final_answer' }
    }),
    JSON.stringify({ type: 'turn.completed' })
  ].join('\n')

  const parsed = parseCodexJsonl(jsonl)
  assert.deepEqual(parsed, {
    threadId: '01a2d3c7-72da-78c0-87d4-59ab64aea021',
    text: 'Created poster.'
  })
  assert.equal(parseCodexJsonl('Plain text reply'), null)
})

test('runAgent collects Codex generated_images/<thread_id> artifacts and cwd artifacts', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fs-codex-art-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const codexHome = join(dir, 'codex-home')
  const threadId = '01a2d3c7-72da-78c0-87d4-59ab64aea021'
  const genDir = join(codexHome, 'generated_images', threadId)
  mkdirSync(genDir, { recursive: true })

  const script = join(dir, 'fake-codex.mjs')
  writeFileSync(
    script,
    `import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
const png = Buffer.from(${JSON.stringify(TINY_PNG.toString('base64'))}, 'base64');
writeFileSync(join(${JSON.stringify(genDir)}, 'poster.png'), png);
writeFileSync(join(process.cwd(), 'summary.html'), '<h1>Poster</h1>');
process.stdout.write(
  JSON.stringify({ type: 'thread.started', thread_id: ${JSON.stringify(threadId)} }) + '\\n' +
  JSON.stringify({ type: 'item.completed', item: { id: 'i1', type: 'agent_message', text: 'Designed a poster.', phase: 'final_answer' } }) + '\\n'
);
`
  )

  const prevCodexHome = process.env.CODEX_HOME
  process.env.CODEX_HOME = codexHome
  t.after(() => {
    if (prevCodexHome === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = prevCodexHome
  })

  const collected: AgentArtifact[] = []
  const reply = await runAgent(
    new AbortController().signal,
    {
      id: 'codex',
      exe: script,
      node: process.execPath,
      onArtifact: (art) => collected.push(art)
    },
    'Design a poster'
  )

  assert.equal(reply, 'Designed a poster.')
  assert.equal(collected.length, 2)
  const poster = collected.find((a) => a.name === 'poster.png')
  const html = collected.find((a) => a.name === 'summary.html')
  assert(poster)
  assert.equal(poster.mime, 'image/png')
  assert.equal(Buffer.compare(Buffer.from(poster.bytes), TINY_PNG), 0)
  assert(html)
  assert.equal(html.mime, 'text/html')
})

test('content.chatSend persists generated image & SVG artifacts with previews and opens verified files', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Artifacts Studio' })).active
  f.ports.agentPaths = async () => [process.execPath]

  // Turn 1: Agent emits a generated PNG poster artifact via onArtifact
  f.ports.planAgent = async (_signal, launch) => {
    launch.onArtifact?.({ name: 'poster-2017.png', mime: 'image/png', bytes: new Uint8Array(TINY_PNG) })
    return 'Designed a **2017 Global Cybersecurity Market** poster.'
  }

  const first = await f.call('content.chatSend', {
    brand,
    engine: 'codex',
    message: 'Design a poster'
  })
  assert.equal(first.files.length, 1)
  const poster = first.files[0]
  assert.equal(poster.name, 'poster-2017.png')
  assert.equal(poster.mime, 'image/png')
  assert.equal(poster.source, 'generated')
  const assistantMsg = first.messages.find((m) => m.role === 'assistant')!
  assert.equal(poster.messageId, assistantMsg.id)
  assert(poster.previewUrl?.startsWith('data:image/png;base64,'))
  assert(existsSync(poster.path))
  assert.equal(Buffer.compare(readFileSync(poster.path), TINY_PNG), 0)

  // Verify content.chatOpenFile opens the verified file path
  let openedPath = ''
  f.ports.openPath = async (p) => {
    openedPath = p
  }
  await f.call('content.chatOpenFile', {
    brand,
    sessionId: first.session.id,
    fileId: poster.id
  })
  assert.equal(openedPath, poster.path)

  // Turn 2: Text-only reply containing a fenced SVG block captures graphic.svg automatically
  f.ports.planAgent = async () =>
    'Here is a vector diagram:\n\n```svg\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>\n```'

  const second = await f.call('content.chatSend', {
    brand,
    sessionId: first.session.id,
    engine: 'codex',
    message: 'Create an SVG icon'
  })
  assert.equal(second.files.length, 2)
  const svg = second.files.find((x) => x.name === 'graphic.svg')!
  assert(svg)
  assert.equal(svg.mime, 'image/svg+xml')
  assert.equal(svg.source, 'generated')
  assert(svg.previewUrl?.startsWith('data:image/svg+xml;base64,'))
  assert(svg.textContent?.includes('<circle'))
})

test('delivery.approveBatch stages only selected conversation artifacts and rejects forged IDs', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Selective Publish' })).active
  f.ports.agentPaths = async () => [process.execPath]
  f.ports.approve = async () => true
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: 'inst-1', name: 'Main' }] })

  const remote = {
    accountId: 'wx-1',
    appId: 'app-wx',
    appName: '微信公众号',
    accountName: 'Brand Weixin',
    enabled: true,
    allowedActions: ['get', 'open']
  }
  f.ports.work = async (_, __, op) =>
    op === 'get' ? { account: remote, remark: '' } : { records: [remote], total: 1 }
  const accountId = await f.call('work.import', {
    brand,
    instance: 'inst-1',
    appId: 'app-wx',
    accountId: 'wx-1',
    accountName: 'Brand Weixin',
    handle: 'brand_wx'
  })

  // Create a session with 2 PNG posters and 2 assistant drafts
  let turn = 0
  let capturedAdaptPrompt = ''
  f.ports.planAgent = async (_signal, launch, prompt) => {
    if (prompt.includes('Prepare a finished social post')) {
      capturedAdaptPrompt = prompt
      return JSON.stringify({ title: 'Selected Draft', body: 'Adapted selected body' })
    }
    turn++
    if (turn === 1) {
      launch.onArtifact?.({ name: 'poster-v1.png', mime: 'image/png', bytes: new Uint8Array(TINY_PNG) })
      return '# Draft V1\n\nFirst draft body about cloud security.'
    }
    launch.onArtifact?.({ name: 'poster-v2.png', mime: 'image/png', bytes: new Uint8Array(TINY_PNG) })
    return '# Draft V2\n\nSecond draft body about AI defense.'
  }

  const s1 = await f.call('content.chatSend', { brand, engine: 'codex', message: 'Write V1 and poster' })
  const s2 = await f.call('content.chatSend', {
    brand,
    sessionId: s1.session.id,
    engine: 'codex',
    message: 'Write V2 and poster'
  })
  const posterV2 = s2.files.find((x) => x.name === 'poster-v2.png')!
  const draftV1 = s2.messages.find((m) => m.role === 'assistant' && m.content.includes('Draft V1'))!
  assert(posterV2 && draftV1)

  // Rejects forged artifact IDs
  const bad = await f.app.dispatch({
    v: 1,
    op: 'delivery.approveBatch',
    data: {
      brand,
      sessionId: s2.session.id,
      artifactIds: ['file:00000000-0000-4000-8000-000000000000'],
      attachments: [],
      audience: 'public',
      permitted: true,
      targets: [
        {
          account: accountId,
          engine: 'codex',
          instance: 'inst-1',
          mode: 'publish',
          due: Date.now() + 3600000
        }
      ]
    }
  })
  assert.deepEqual(bad, { ok: false, error: 'forbidden' })

  // Succeeds with ONLY poster-v2.png (1 cover, satisfying Weixin's 1-cover rule!) + Draft V1
  const res = await f.call('delivery.approveBatch', {
    brand,
    sessionId: s2.session.id,
    artifactIds: ['file:' + posterV2.id, 'draft:' + draftV1.id],
    attachments: [],
    audience: 'public',
    permitted: true,
    targets: [
      {
        account: accountId,
        engine: 'codex',
        instance: 'inst-1',
        mode: 'publish',
        due: Date.now() + 3600000
      }
    ]
  })
  assert.equal(res.jobs.length, 1)
  assert.match(capturedAdaptPrompt, /Draft V1/)
  assert.match(capturedAdaptPrompt, /poster-v2\.png/)
  assert(!capturedAdaptPrompt.includes('poster-v1.png'))
  assert(!capturedAdaptPrompt.includes('Second draft body'))
  const stagedAssets = f.app.state.db
    .prepare('SELECT name FROM assets WHERE brand=?')
    .all(brand) as Array<{ name: string }>
  assert.deepEqual(
    stagedAssets.map((a) => a.name),
    ['poster-v2.png']
  )
})
