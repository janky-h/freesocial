import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './support'
import { centerPreset } from '../src/shared/accountCenter'
import { randomUUID } from 'node:crypto'

test('dashboard shows the last accepted Account Center sample without a watch and isolates each binding', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'One' })).active
  const { id } = await f.call('account.add', { brand, label: 'Field notes', platform: 'douyin' })
  await f.call('account.bindBrowser', { brand, id, instance: 'primary' })
  const details = {
    name: 'Studio',
    publicId: 'studio',
    followers: '1.2万',
    following: '0',
    likes: null,
    posts: '12'
  }
  const insert = f.app.state.db
    .prepare(`INSERT INTO account_profiles(brand,id,sample,instance,work_id,source,url,revision,observed_at,details,accepted)
    VALUES(?,?,?,?,?,'dsphere-agent',?,'revision',?,?,?)`)
  const url = centerPreset('douyin')
  const sample = randomUUID()
  insert.run(
    brand,
    id,
    randomUUID(),
    'primary',
    '',
    url,
    1,
    JSON.stringify({ ...details, posts: '10' }),
    1
  )
  insert.run(brand, id, sample, 'primary', '', url, 2, JSON.stringify(details), 1)
  insert.run(brand, id, randomUUID(), 'primary', '', url, 3, JSON.stringify(details), 0)
  insert.run(brand, id, randomUUID(), 'secondary', '', url, 4, JSON.stringify(details), 1)
  insert.run(brand, id, randomUUID(), 'primary', 'work', url, 5, JSON.stringify(details), 1)
  insert.run(
    brand,
    id,
    randomUUID(),
    'primary',
    '',
    'https://www.douyin.com/user/other',
    6,
    JSON.stringify(details),
    1
  )
  f.restart()
  const dashboard = await f.call('social.dashboard', { brand })
  assert.deepEqual(dashboard.watches, [])
  assert.deepEqual(dashboard.profiles, [{ accountId: id, profile: { sample, observedAt: 2, details } }])
  assert.deepEqual(dashboard.profiles[0].profile, await f.call('account.center', { brand, id }))
  await f.call('account.bindBrowser', { brand, id, instance: null })
  assert.deepEqual((await f.call('social.dashboard', { brand })).profiles, [])
  const other = (await f.call('workspace.create', { name: 'Two' })).active
  await assert.rejects(f.call('social.dashboard', { brand }), /forbidden/)
  assert.deepEqual((await f.call('social.dashboard', { brand: other })).profiles, [])
})
