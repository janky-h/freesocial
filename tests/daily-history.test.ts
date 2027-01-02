import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { centerPreset } from '../src/shared/accountCenter'
import { fixture } from './support'

test('daily points keep original intraday samples and use the local observation day across a restart', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Daily' })).active
  const { id } = await f.call('account.add', { brand, platform: 'douyin', label: 'Harbor' })
  await f.call('account.bindBrowser', { brand, id, instance: 'desk' })
  const query = { brand, id, from: '2026-01-01', to: '2026-01-31' }
  const db = f.app.state.db
  const insert =
    db.prepare(`INSERT INTO account_profiles(brand,id,sample,instance,work_id,source,url,revision,observed_at,details,accepted)
    VALUES(?,?,?,'desk','','dsphere-agent',?,'r1',?,?,?)`)
  function reading(day: number, hour: number, followers: string, accepted = 1) {
    insert.run(
      brand,
      id,
      randomUUID(),
      centerPreset('douyin'),
      new Date(2026, 0, day, hour).getTime(),
      JSON.stringify({
        name: 'Harbor',
        publicId: 'harbor',
        followers,
        following: '0',
        likes: null,
        posts: '5'
      }),
      accepted
    )
  }
  reading(5, 12, '24')
  reading(5, 23, '25')
  reading(6, 0, '26')
  reading(6, 1, '28', 0)
  reading(8, 4, '1.1万')
  const rows = await f.call('account.profileDays', query)
  assert.deepEqual(
    rows.map((r) => [r.day, r.details.followers]),
    [
      ['2026-01-05', '25'],
      ['2026-01-06', '26'],
      ['2026-01-08', '1.1万']
    ]
  )
  assert.equal(rows[0].details.likes, null)
  assert.equal(rows[0].details.following, '0')
  assert.equal(db.prepare('SELECT count(*) AS n FROM profile_days').get()?.n, 5)
  db.exec('DROP TRIGGER stamp_profile_days; DROP TABLE profile_days')
  f.restart()
  assert.deepEqual(await f.call('account.profileDays', query), rows)
  await f.call('account.bindBrowser', { brand, id, instance: 'another' })
  assert.deepEqual(await f.call('account.profileDays', query), [])
})
