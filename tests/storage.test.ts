import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fixture, doc } from './support'
import { openDb } from '../src/main/runtime/core/storage'
import { Runtime } from '../src/main/runtime/core/dispatch'

test('two independent windows cannot replace a revision or report a failed write as saved', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: '海边' })).active
  const data = doc(brand)
  await f.call('brief.save', data)
  const db = openDb(join(f.dir, 'app.sqlite'))
  const other = new Runtime(db, f.ports, () => {})
  t.after(() => {
    other.dispose()
    db.close()
  })
  await f.call('brief.save', { ...data, body: 'saved', revision: 1 })
  const conflict = await other.dispatch({ v: 1, op: 'brief.save', data: { ...data, revision: 1 } })
  assert.deepEqual(conflict, { ok: false, error: 'stale' })
  db.exec('PRAGMA query_only=ON')
  assert.deepEqual(await other.dispatch({ v: 1, op: 'brief.save', data: { ...data, revision: 2 } }), {
    ok: false,
    error: 'storage'
  })
  f.restart()
  const read = await f.call('brief.read', { brand, id: data.id })
  assert.equal(read.revision, 2)
  assert.equal(read.body, 'saved')
})
test('opening a version one workspace adds Work links and preserves drafts', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'One' })).active
  const input = doc(brand)
  await f.call('brief.save', input)
  f.app.state.db.exec(
    'ALTER TABLE profiles DROP COLUMN revision; ALTER TABLE profiles DROP COLUMN vaultId; DROP TABLE comments; DROP TABLE samples; DROP TABLE watches; DROP TABLE deliveries; DROP TABLE work_creations; DROP TABLE work_links; PRAGMA user_version=1'
  )
  f.restart()
  assert.equal(f.app.state.db.prepare('PRAGMA user_version').get()?.user_version, 6)
  assert.equal((await f.call('workspace.list', {})).drafts[0].body, input.body)
  assert.deepEqual(f.app.state.db.prepare('PRAGMA foreign_key_check').all(), [])
})
test('schema 5 migrates with a separate intact snapshot and preserves draft history', async (t) => {
  const { readdirSync } = await import('node:fs')
  const { DatabaseSync } = await import('node:sqlite')
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Migration' })).active
  await f.call('brief.save', doc(brand))
  f.app.state.db.exec('DROP TABLE briefing_steps; PRAGMA user_version=5')
  f.restart()
  const file = readdirSync(f.dir).find((name) => name.startsWith('app.sqlite.before-v6-'))
  assert(file)
  const backup = new DatabaseSync(join(f.dir, file), { readOnly: true })
  try {
    assert.equal(backup.prepare('PRAGMA user_version').get()?.user_version, 5)
    assert.equal(backup.prepare('SELECT COUNT(*) n FROM revisions').get()?.n, 1)
    assert.equal(f.app.state.db.prepare('PRAGMA user_version').get()?.user_version, 6)
    assert.equal(f.app.state.db.prepare('SELECT COUNT(*) n FROM briefing_steps').get()?.n, 0)
  } finally {
    backup.close()
  }
})
