import { test } from 'node:test'
import assert from 'node:assert/strict'
import { campaignFixture } from './campaign-fixture'

test('a version without the media its platform requires is not compliant', async (t) => {
  const { f, brand, add, image, video } = await campaignFixture(t)
  const xhs = await add('xiaohongshu', 'XHS')
  const douyin = await add('douyin', 'Douyin')
  const weixin = await add('weixin-official', 'Weixin')
  const camp = await f.call('campaign.create', {
    brand,
    title: 'Harbor',
    sourceBrief: 'Morning ferry notes.',
    accountIds: [xhs, douyin, weixin]
  })
  for (const v of camp.variants) assert.equal(v.compliance.passed, false, v.platform)
  const stage = () =>
    f.call('campaign.stageBatch', { brand, campaignId: camp.id, accountIds: [xhs, douyin, weixin] })
  assert.equal((await stage()).blocked.length, 3)

  const save = (accountId: string, assetIds: string[]) =>
    f.call('campaign.saveVariant', {
      brand,
      campaignId: camp.id,
      accountId,
      title: accountId === douyin ? '' : 'Harbor',
      body: 'Morning ferry notes.',
      assetIds
    })
  const [img, clip] = [await image(), await video()]
  const wrong = await save(douyin, [img])
  assert.equal(wrong.variants.find((v) => v.accountId === douyin)!.compliance.passed, false)
  await save(douyin, [clip])
  await save(xhs, [img])
  await save(weixin, [img])
  assert.equal((await stage()).staged.length, 3)
})
