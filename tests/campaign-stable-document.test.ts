import { test } from 'node:test'
import assert from 'node:assert/strict'
import { campaignFixture } from './campaign-fixture'

test('staging a version again reuses its document and only adds a revision for changed copy', async (t) => {
  const { f, brand, add, image } = await campaignFixture(t)
  const xhs = await add('xiaohongshu', 'XHS')
  const camp = await f.call('campaign.create', {
    brand,
    title: 'Harbor',
    sourceBrief: 'Morning ferry notes.',
    assetIds: [await image()],
    accountIds: [xhs]
  })
  const stage = async () =>
    (await f.call('campaign.stageBatch', { brand, campaignId: camp.id, accountIds: [xhs] })).staged[0]
  const first = await stage()
  const second = await stage()
  assert.equal(second.docId, first.docId)
  assert.equal(second.revision, first.revision)
  await f.call('campaign.saveVariant', {
    brand,
    campaignId: camp.id,
    accountId: xhs,
    title: 'Harbor',
    body: 'Evening ferry notes.'
  })
  const third = await stage()
  assert.equal(third.docId, first.docId)
  assert.equal(third.revision, first.revision + 1)
})
