import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runAgent } from '../src/features/setup/launch'
import { fixture } from './support'

function slowAgentScript(dir: string, delayMs: number, reply = 'Completed report') {
  const file = join(dir, `slow-agent-${delayMs}.mjs`)
  writeFileSync(
    file,
    `let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  setTimeout(() => {
    process.stdout.write(${JSON.stringify(reply)});
  }, ${delayMs});
});
`
  )
  return file
}

test('runAgent reports timeout instead of agent-unavailable and respects caller deadline and cancel', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fs-agent-timeout-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const script = slowAgentScript(dir, 180, 'Long research response')

  // Fails with explicit timeout when the safety timeout is shorter than execution.
  await assert.rejects(
    runAgent(
      new AbortController().signal,
      { id: 'codex', exe: script, node: process.execPath },
      'research',
      undefined,
      60
    ),
    /timeout/
  )

  // Fails with canceled when the caller aborts explicitly.
  const ac = new AbortController()
  setTimeout(() => ac.abort(), 50)
  await assert.rejects(
    runAgent(
      ac.signal,
      { id: 'codex', exe: script, node: process.execPath },
      'research',
      undefined,
      5000
    ),
    /canceled/
  )

  // Succeeds when given sufficient time (no premature 50s kill).
  const out = await runAgent(
    new AbortController().signal,
    { id: 'codex', exe: script, node: process.execPath },
    'research',
    undefined,
    5000
  )
  assert.equal(out, 'Long research response')
})

test('content.chatSend maps TimeoutError to timeout and rolls back failed turns cleanly', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Timeout test' })).active
  f.ports.agentPaths = async () => [process.execPath]

  // 1. Failing on a brand-new session leaves no orphaned session or disk folder.
  f.ports.planAgent = async () => {
    const err = new Error('timed out')
    err.name = 'TimeoutError'
    throw err
  }
  const failed = await f.app.dispatch({
    v: 1,
    op: 'content.chatSend',
    data: { brand, engine: 'codex', message: 'write a deep research report' }
  })
  assert.deepEqual(failed, { ok: false, error: 'timeout' })
  assert.equal((await f.call('content.chatList', { brand })).length, 0)

  // 2. Failing on an existing session with attached files preserves the session and files, rolling back only the unanswered turn.
  const attached = await f.call('content.chatAttachBytes', {
    brand,
    engine: 'codex',
    name: 'brief.md',
    mime: 'text/markdown',
    bytes: new TextEncoder().encode('# Brief\nContext notes')
  })
  assert(existsSync(attached.folderPath))
  const failedExisting = await f.app.dispatch({
    v: 1,
    op: 'content.chatSend',
    data: {
      brand,
      sessionId: attached.session.id,
      engine: 'codex',
      message: 'expand this brief into a full report'
    }
  })
  assert.deepEqual(failedExisting, { ok: false, error: 'timeout' })
  const after = await f.call('content.chatRead', { brand, id: attached.session.id })
  assert.equal(after.files.length, 1)
  assert.equal(after.messages.length, 0)
  assert(existsSync(after.folderPath))
})
