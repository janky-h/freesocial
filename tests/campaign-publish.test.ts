import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { formatApprovalPrompt } from '../src/main/confirm'
import { PNG, campaignFixture } from './campaign-fixture'

async function setup(t: TestContext, count = 1) {
  const x = await campaignFixture(t)
  const { f, brand } = x
  const accounts: string[] = []
  for (let i = 0; i < count; i++)
    accounts.push(await x.add('xiaohongshu', 'XHS ' + i, 'harbor' + (i + 1)))
  const img = await x.image()
  const body = '**清晨** 的渡轮 ' + '海'.repeat(700)
  const camp = await f.call('campaign.create', {
    brand,
    title: '海边日记',
    sourceBrief: body,
    assetIds: [img],
    accountIds: accounts,
    engine: 'codex'
  })
  const load = async () => (await f.call('campaign.list', { brand }))[0]
  const targets = async (
    over: Partial<{
      engine: string
      mode: 'publish' | 'draft'
      due: number | null
      instance: string
    }> = {}
  ) =>
    (await load()).variants.map((v) => ({
      accountId: v.accountId,
      fingerprint: v.fingerprint,
      engine: 'codex',
      instance: 'ds-1',
      mode: 'publish' as const,
      due: null as number | null,
      ...over
    }))
  const approve = (list: Awaited<ReturnType<typeof targets>>) =>
    f.call('campaign.approve', {
      brand,
      campaignId: camp.id,
      audience: 'public',
      permitted: true,
      targets: list
    })
  const edit = (accountId: string, text: string) =>
    f.call('campaign.saveVariant', {
      brand,
      campaignId: camp.id,
      accountId,
      title: '海边日记',
      body: text,
      engine: 'codex'
    })
  return { ...x, accounts, img, body, camp, load, targets, approve, edit }
}
const later = () => Date.now() + 3600_000

test('approval publishes the exact reviewed copy once and records the delivery', async (t) => {
  const { f, brand, body, approvals, control, deliveries, load, targets, approve, edit, accounts } =
    await setup(t)
  const list = await targets()
  const { jobs } = await approve(list)
  assert.equal(jobs[0].state, 'verified', JSON.stringify(deliveries()))
  assert.equal(approvals.length, 1)
  const shown = formatApprovalPrompt(approvals[0], 'en').targets![0]
  assert.equal(shown.content, '海边日记\n\n' + body)
  assert.equal(shown.details![0].tool, 'codex')
  assert.deepEqual(control.typed, { t: '海边日记', b: body })
  assert.equal(control.uploads, 1)

  f.restart()
  const v = (await load()).variants[0]
  assert.equal(v.lastDeliveryId, jobs[0].id)
  assert.equal(v.delivery!.state, 'verified')
  assert.equal(v.delivery!.reference, 'https://www.xiaohongshu.com/explore/abc123')
  assert(v.locked)
  const summary = await f.call('social.list', { brand })
  assert.equal(summary.jobs[0].campaignId, v.campaignId)
  await assert.rejects(approve(await targets()), /delivery-locked/)
  await assert.rejects(edit(accounts[0], 'again'), /delivery-locked/)
  assert.deepEqual(control.clicks, ['p'])
})

test('concurrent approvals, bypasses and deletion cannot duplicate or orphan a delivery', async (t) => {
  const { f, brand, camp, deliveries, targets, approve } = await setup(t)
  const list = await targets({ due: later() })
  const results = await Promise.allSettled([approve(list), approve(list)])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal(deliveries().length, 1)
  const d = deliveries()[0]
  await assert.rejects(f.call('campaign.delete', { brand, id: camp.id }), /delivery-locked/)
  await assert.rejects(
    f.call('delivery.approve', {
      brand,
      id: String(d.doc),
      revision: 1,
      account: String(d.account),
      engine: 'codex',
      instance: 'ds-1',
      audience: 'public',
      permitted: true,
      due: later()
    }),
    /forbidden/
  )
  await assert.rejects(
    f.call('brief.save', {
      brand,
      id: String(d.doc),
      revision: 1,
      title: 'x',
      body: 'y',
      source: null,
      account: String(d.account),
      attachments: [],
      reminder: null
    }),
    /forbidden/
  )
  await f.call('delivery.cancel', { brand, id: String(d.id) })
  await approve(await targets({ due: later() }))
  assert.equal(deliveries()[1].doc, d.doc)
  assert.equal(deliveries()[1].revision, 1)
})

test('stale, declined, unavailable and non-compliant approvals create nothing', async (t) => {
  const { f, brand, accounts, control, approvals, deliveries, targets, approve, edit } = await setup(
    t,
    2
  )
  const before = await targets({ due: later() })
  await edit(accounts[0], '新的文案')
  await assert.rejects(approve(before), /stale/)
  await assert.rejects(approve(await targets({ due: Date.now() - 1000 })), /schedule-past/)
  await assert.rejects(approve(await targets({ instance: 'other' })), /invalid/)
  const mixed = await targets({ due: later() })
  mixed[1].engine = 'claude'
  await assert.rejects(approve(mixed))
  assert.equal(approvals.length, 0)

  control.approve = false
  await assert.rejects(approve(await targets()), /canceled/)

  f.ports.approve = async () => {
    await edit(accounts[1], '确认期间被修改')
    return true
  }
  await assert.rejects(approve(await targets()), /stale/)

  f.ports.approve = async () => {
    const pb = await f.call('playbook.get', { brand })
    await f.call('playbook.save', {
      brand,
      expectedRevision: pb.revision,
      positioning: '',
      toneTags: [],
      languages: [],
      pillars: [],
      facts: [],
      faqs: [],
      rules: [
        {
          id: 'r',
          category: 'custom',
          phrase: '新的文案',
          replacement: '',
          platforms: [],
          severity: 'block'
        }
      ]
    })
    return true
  }
  await assert.rejects(approve(await targets()), /compliance-blocked/)
  await assert.rejects(approve(await targets()), /compliance-blocked/)
  assert.equal(deliveries().length, 0)
  assert.equal(control.sessions, 0)

  f.ports.approve = async () => true
  const { jobs } = await approve((await targets({ due: later() })).slice(1))
  assert.deepEqual(
    jobs.map((j) => j.state),
    ['scheduled']
  )
})

test('a saved draft can be published once, and an unconfirmed post stays locked', async (t) => {
  const { control, load, targets, approve } = await setup(t)
  assert.equal((await approve(await targets({ mode: 'draft' }))).jobs[0].state, 'drafted')
  const v = (await load()).variants[0]
  assert(!v.locked && v.alreadyDrafted)
  await assert.rejects(approve(await targets({ mode: 'draft' })), /duplicate/)
  control.failSubmit = true
  assert.equal((await approve(await targets())).jobs[0].state, 'uncertain')
  assert((await load()).variants[0].locked)
  await assert.rejects(approve(await targets()), /delivery-locked/)
})

test('stopping a job that waits in the queue does not leave it scheduled', async (t) => {
  const { f, brand, targets, approve, deliveries } = await setup(t)
  let release!: () => void
  const busy = f.app.queue.enqueue(
    { id: 'busy', brand, kind: 'sync', account: 'x', instance: 'ds-1' },
    new AbortController().signal,
    () => new Promise<void>((r) => (release = r))
  )
  const pending = approve(await targets())
  while (!deliveries().length) await new Promise((r) => setTimeout(r, 5))
  f.app.cancel(String(deliveries()[0].id))
  release()
  await busy
  assert.equal((await pending).jobs[0].state, 'blocked')
})

test('a chat session becomes a campaign with per-platform media and no external calls', async (t) => {
  const { f, brand, add, approvals, control } = await campaignFixture(t)
  const xhs = await add('xiaohongshu', 'XHS')
  const douyin = await add('douyin', 'Douyin')
  const manual = await add('x', 'X', 'harbor', false)
  control.reply = () => '# 海边日记\n\n**清晨**的[渡轮](https://example.com)。\n\n![图](a.png)\n\n#旅行'
  const chat = await f.call('content.chatSend', { brand, engine: 'codex', message: '写一篇' })
  const sessionId = chat.session.id
  const attach = (name: string, mime: string, bytes: Uint8Array<ArrayBuffer>) =>
    f.call('content.chatAttachBytes', { brand, sessionId, engine: 'codex', name, mime, bytes })
  await attach('a.png', 'image/png', new Uint8Array(PNG))
  const detail = await attach('v.mp4', 'video/mp4', new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 1]))
  const draft = 'draft:' + detail.messages.find((m) => m.role === 'assistant')!.id
  const input = {
    brand,
    sessionId,
    artifactIds: [draft, ...detail.files.map((x) => 'file:' + x.id)],
    targets: [{ accountId: xhs }, { accountId: douyin }, { accountId: manual }],
    mode: 'draft' as const,
    engine: 'codex'
  }
  const calls = control.prompts.length
  await assert.rejects(
    f.call('campaign.createFromSession', {
      ...input,
      targets: [{ accountId: xhs, coverId: sessionId }]
    }),
    /forbidden/
  )
  const camp = await f.call('campaign.createFromSession', input)
  await f.call('campaign.createFromSession', input)
  assert.equal(control.prompts.length, calls)
  assert.equal(approvals.length + control.sessions, 0)
  const media = (await f.call('workspace.list', {})).media
  assert.equal(media.length, 2)
  const name = (i: number) => camp.variants[i].assetIds.map((a) => media.find((m) => m.id === a)!.name)
  assert.equal(camp.sessionId, sessionId)
  assert.equal(camp.variants[0].title, '海边日记')
  assert.equal(camp.variants[0].body, '清晨的渡轮 (https://example.com)。\n\n#旅行')
  assert.equal(camp.variants[0].mode, 'draft')
  assert.deepEqual(name(0), ['a.png'])
  assert.deepEqual(name(1), ['v.mp4'])
  assert(camp.variants[2].manualOnly)
  assert(camp.variants.every((v) => v.compliance.passed))

  // Batch adaptation asks once, keeps going after one failure and protects manual edits.
  let n = 0
  control.reply = () => (n++ ? 'nope' : JSON.stringify({ title: '新标题', body: '新正文' }))
  const res = await f.call('campaign.adaptAll', {
    brand,
    campaignId: camp.id,
    accountIds: [xhs, douyin],
    engine: 'codex'
  })
  assert.equal(approvals.length, 1)
  assert.deepEqual(res.adapted, [xhs])
  assert.deepEqual(res.failed, [{ accountId: douyin, error: 'adapt-invalid' }])
  assert.equal(res.campaign.variants[1].body, camp.variants[1].body)
  await f.call('campaign.saveVariant', {
    brand,
    campaignId: camp.id,
    accountId: xhs,
    title: '手改',
    body: '手改'
  })
  await assert.rejects(
    f.call('campaign.adaptAll', { brand, campaignId: camp.id, accountIds: [xhs], engine: 'codex' }),
    /stale/
  )
})
