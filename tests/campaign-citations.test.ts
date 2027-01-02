import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { campaignFixture } from './campaign-fixture'

test('campaign citations survive restart and reject source changes during approval', async (t) => {
  const { f, brand, add, image, deliveries } = await campaignFixture(t)
  const account = await add('xiaohongshu', 'Harbor', 'harbor1')
  const watchId = randomUUID()
  const url = 'https://www.xiaohongshu.com/explore/abc123'
  const db = f.app.state.db
  db.prepare(
    "INSERT INTO watches(id,brand,kind,url,account,binding,engine,identity) VALUES(?,?,'post',?,?,'b','codex','i')"
  ).run(watchId, brand, url, account)
  db.prepare(
    "INSERT INTO comments(watch,key,author,body,posted,firstSeen) VALUES(?,'key','Reader','When?','today',1)"
  ).run(watchId)
  const citations = await f.call('triage.sources', {
    brand,
    items: [{ watchId, commentKey: 'key', body: 'When?' }]
  })
  assert.equal(citations[0].watchId, watchId)
  const input = {
    brand,
    title: 'Sailing',
    sourceUrl: url,
    sourceBrief: 'Tomorrow',
    citations,
    assetIds: [await image()],
    accountIds: [account],
    engine: 'codex'
  }
  const camp = await f.call('campaign.create', input)
  f.restart()
  const approve = () =>
    f.call('campaign.approve', {
      brand,
      campaignId: camp.id,
      audience: 'public',
      permitted: true,
      targets: [
        {
          accountId: account,
          fingerprint: camp.variants[0].fingerprint,
          engine: 'codex',
          instance: 'ds-1',
          mode: 'publish',
          due: Date.now() + 3600000
        }
      ]
    })
  let prompts = 0
  f.ports.approve = async () => {
    prompts++
    f.app.state.db.prepare('DELETE FROM comments WHERE watch=?').run(watchId)
    return true
  }
  await assert.rejects(approve(), /citation-stale/)
  await assert.rejects(approve(), /citation-stale/)
  await assert.rejects(f.call('campaign.create', input), /citation-stale/)
  assert.equal(prompts, 1)
  assert.deepEqual(deliveries(), [])
})
