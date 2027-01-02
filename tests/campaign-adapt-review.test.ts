import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatApprovalPrompt } from '../src/main/confirm'
import { campaignFixture } from './campaign-fixture'

test('adaptation shows all shared material and never silently cuts or accepts invalid copy', async (t) => {
  const { f, brand, add, approvals, control } = await campaignFixture(t)
  const xhs = await add('xiaohongshu', 'XHS')
  const camp = await f.call('campaign.create', {
    brand,
    title: 'Harbor',
    sourceBrief: 'a'.repeat(900) + ' TAIL-MARKER',
    accountIds: [xhs]
  })
  const adapt = () =>
    f.call('campaign.adapt', { brand, campaignId: camp.id, accountId: xhs, engine: 'codex' })
  control.reply = () => JSON.stringify({ title: 'Harbor', body: 'b'.repeat(1200) })
  const result = await adapt()
  const prompt = formatApprovalPrompt(approvals[0], 'en')
  assert.doesNotMatch(prompt.title, /reply/i)
  assert.match(prompt.preview!, /TAIL-MARKER/)
  assert.match(formatApprovalPrompt(approvals[0], 'zh-CN').title, /改写/)
  assert.equal(result.body.length, 1200)
  assert.equal(result.compliance.passed, false)
  control.reply = () => 'Sorry, I cannot help with that.'
  await assert.rejects(adapt(), /adapt-invalid/)
})
