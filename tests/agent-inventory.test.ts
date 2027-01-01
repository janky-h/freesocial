import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'
import { saveInventory } from '../src/features/setup/inventory'

test('the local inventory survives restart and retains earlier evidence for a missing agent', async (t) => {
  const f = fixture(t)
  f.app.state.db.exec('DROP TABLE local_agents')
  f.restart()
  assert.deepEqual(await f.call('agent.list', {}), [])
  const result = { id: 'codex', locations: ['/example/codex'], version: '1.0.0' }
  const saved = saveInventory(f.app.state.db, [result])
  assert(saved[0].detected && saved[0].lastSeen)
  f.restart()
  await f.call('workspace.create', { name: 'Other brand' })
  assert.deepEqual(await f.call('agent.list', {}), saved)
  const missing = saveInventory(f.app.state.db, [{ id: result.id, locations: [], version: null }])
  assert.deepEqual(missing, [
    { ...saved[0], detected: false, direct: false, checkedAt: missing[0].checkedAt }
  ])
  f.restart()
  assert.deepEqual(await f.call('agent.list', {}), missing)
  const updated = saveInventory(f.app.state.db, [{ ...result, locations: ['/new/codex'] }])
  assert.equal(updated.length, 1)
  assert(updated[0].detected)
  assert.deepEqual(updated[0].locations, ['/new/codex'])
})

test('a failed inventory write rolls back the entire scan', async (t) => {
  const f = fixture(t)
  const db = f.app.state.db
  const tool = { id: 'codex', locations: ['/example/codex'], version: null }
  const saved = saveInventory(db, [tool])
  db.exec(`CREATE TRIGGER fail_scan BEFORE INSERT ON local_agents WHEN NEW.id='gemini'
    BEGIN SELECT RAISE(ABORT, 'fixture'); END`)
  assert.throws(() =>
    saveInventory(db, [
      { ...tool, locations: [] },
      { ...tool, id: 'gemini' }
    ])
  )
  f.restart()
  assert.deepEqual(await f.call('agent.list', {}), saved)
})
