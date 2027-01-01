import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { tools } from '../src/shared/catalog'
import { agentFor, canUseAgent, supportsDirect, directExecutable } from '../src/shared/agents'
import { engineId } from '../src/features/social/engine'
import { invocation, agentOutput } from '../src/features/setup/launch'
import { fixture } from './support'

test('only registered direct agents and valid model IDs can be chosen', () => {
  for (const tool of tools) {
    const key = tool.id
    assert.equal(agentFor(key), tool)
    const records = [{ id: key, detected: true, direct: true }]
    assert(engineId.safeParse(key).success)
    assert(canUseAgent(key, records, true))
    if (supportsDirect(key)) assert(invocation(key).args.length)
    else assert(canUseAgent(key, [{ ...records[0], direct: false }], true, true))
    assert(!canUseAgent('guided:' + key, records, true))
    assert(!canUseAgent(key, records, false))
    assert(!canUseAgent(key, [{ ...records[0], direct: false }], true))
  }
  for (const key of ['/bin/sh', 'guided:sh', 'guided:guided:codex', '--print', 'claude --other']) {
    assert(!engineId.safeParse(key).success)
    assert.throws(() => invocation(key))
  }
})

test('direct resolution excludes the editor, ambiguous paths and Windows shell wrappers', () => {
  assert.equal(
    directExecutable('cursor', ['/app/bin/code', '/tmp/cursor-agent'], false),
    '/tmp/cursor-agent'
  )
  assert.equal(directExecutable('cursor', ['/app/bin/code'], false), undefined)
  assert.equal(directExecutable('codex', ['/one/codex', '/two/codex'], false), undefined)
  assert.equal(directExecutable('codex', ['codex.cmd'], true), undefined)
  assert.equal(directExecutable('codex', ['codex.cmd', 'codex.exe'], true), 'codex.exe')
  for (const id of [
    'claude',
    'claude-agent-teams',
    'codex',
    'cursor',
    'antigravity',
    'codebuddy',
    'dsh'
  ]) {
    assert(invocation(id).args.length)
  }
  const result = JSON.stringify({
    event: 'result',
    result: { status: 'SUCCESS', response: '{"choice":"read"}' }
  })
  assert.equal(agentOutput('antigravity', '{"event":"init"}\n' + result), '{"choice":"read"}')
  assert.throws(() => agentOutput('antigravity', result + '\n' + result))
})

test('agent secrets are scoped to the selected agent and approved installation', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Agent keys' })).active
  f.ports.agentPaths = async () => [process.execPath]
  const data = { brand, engine: 'codex' }
  const access = await f.call('agent.access', data)
  await f.call('agent.key', { ...data, key: 'fixture-key', revision: access.revision })
  await assert.rejects(f.call('agent.key', { ...data, key: null, revision: access.revision }), /stale/)
  const current = await f.call('agent.access', data)
  assert(current.saved)
  assert(!JSON.stringify(current).includes('fixture-key'))
  f.ports.approve = async () => true
  f.ports.planAgent = async (_, launch, text, key) => {
    assert.equal(key, launch.id === 'codex' ? 'fixture-key' : undefined)
    return text
  }
  await f.call('agent.write', { ...data, prompt: 'first' })
  await f.call('agent.write', { ...data, engine: 'claude', prompt: 'second' })
  await f.call('agent.key', { ...data, key: null, revision: current.revision })
  assert.equal(f.keys.size, 0)
  const response = await f.app.dispatch({
    v: 1,
    op: 'agent.reply',
    data: { brand, request: randomUUID(), answer: 'fake' }
  })
  assert.deepEqual(response, { ok: false, error: 'forbidden' })
})

test('catalog agents can bind a direct loopback service without credentials or a reply channel', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Agent service' })).active
  const engine = 'aider'
  const params = { brand, engine, revision: null, connection: { port: 18080, model: 'local-agent' } }
  f.ports.agentPaths = async () => [process.execPath]
  f.ports.approve = async () => true
  await f.call('agent.service', params)
  await assert.rejects(f.call('agent.service', params), /stale/)
  const original = global.fetch
  t.after(() => {
    global.fetch = original
  })
  global.fetch = async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:18080/v1/chat/completions')
    assert.equal(init?.redirect, 'error')
    assert(!new Headers(init?.headers).has('Authorization'))
    const data = JSON.parse(String(init?.body))
    assert.equal(data.messages[0].content, 'Compose')
    assert.equal(data.tool_choice, 'none')
    return Response.json({ choices: [{ message: { content: 'Draft ready' } }] })
  }
  f.restart()
  assert.equal(await f.call('agent.write', { brand, engine, prompt: 'Compose' }), 'Draft ready')
})
