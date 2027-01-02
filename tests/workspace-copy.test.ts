import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fixture, doc } from './support'
test('portable copy restores content in a clean profile, rejects corrupt media and strips dispatch authority', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Demo' })).active
  const a = await f.call('account.add', { brand, label: 'North', platform: 'douyin' })
  await f.call('account.bindBrowser', { brand, id: a.id, instance: 'private-browser' })
  const bytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 5])
  const media = await f.call('media.create', { brand, kind: 'png', bytes })
  const d = doc(brand)
  await f.call('brief.save', { ...d, attachments: [media.id] })
  const db = f.app.state.db
  db.prepare(
    "INSERT INTO watches(id,brand,kind,url,account,binding,engine,identity,interval) VALUES('w',?,'post','https://www.douyin.com/video/1',?,'b','e','i',24)"
  ).run(brand, a.id)
  db.prepare(
    `INSERT INTO samples VALUES('sample','w',1,'dsphere-agent','https://www.douyin.com/video/1','rev','private-browser','e','{"views":12}','[]',0)`
  ).run()
  const preview = await f.call('workspace.copyPreview', { brand })
  const copy = await f.call('workspace.copy', { brand, revision: preview.revision })
  assert(copy)
  assert(!readFileSync(join(copy, 'workspace.json'), 'utf8').includes('private-browser'))
  f.ports.selectFolder = async () => copy
  const restored = await f.call('workspace.restore', { brand })
  assert(restored)
  const clean = new DatabaseSync(join(restored, 'workspace.sqlite'), { readOnly: true })
  try {
    assert.equal(clean.prepare('SELECT body FROM revisions').get()?.body, d.body)
    assert.equal(clean.prepare('SELECT metrics FROM archived_readings').get()?.metrics, '{"views":12}')
    for (const table of [
      'deliveries',
      'profiles',
      'watches',
      'work_links',
      'browser_bindings',
      'read_grants',
      'reply_attempts',
      'briefing_plans',
      'account_sync_schedules',
      'samples'
    ])
      assert.equal(clean.prepare('SELECT COUNT(*) n FROM ' + table).get()?.n, 0)
  } finally {
    clean.close()
  }
  const files = readdirSync(copy)
  writeFileSync(join(copy, media.id + '.bin'), 'damaged')
  await assert.rejects(f.call('workspace.restore', { brand }), /invalid/)
  assert.deepEqual(readdirSync(copy), files)
  assert.equal((await f.call('brief.read', { brand, id: d.id })).body, d.body)
})
