import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { doc } from './support'
import { campaignFixture } from './campaign-fixture'

test('blocking Brand Playbook rules apply to every delivery approval', async (t) => {
  const { f, brand, add, image, approvals, deliveries } = await campaignFixture(t)
  const account = await add('xiaohongshu', 'XHS')
  const attachments = [await image()]
  const copy = { title: 'Harbor', body: '全网第一的渡轮', attachments }
  const source = await f.call('brief.save', doc(brand))
  const child = await f.call('brief.save', {
    ...doc(brand),
    ...copy,
    id: randomUUID(),
    source: source.id,
    account
  })
  const target = { account, engine: 'codex', instance: 'ds-1', due: Date.now() + 3600_000 }
  const consent = { audience: 'public' as const, permitted: true as const }
  await assert.rejects(
    f.call('delivery.approve', { brand, id: child.id, revision: 1, ...target, ...consent }),
    /compliance-blocked/
  )
  await assert.rejects(
    f.call('delivery.approveBatch', { brand, ...copy, ...consent, targets: [target] }),
    /compliance-blocked/
  )
  assert.equal(approvals.length, 0)
  assert.equal(deliveries().length, 0)
})
