import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './support'

test('FS-002 Asset Hub blocks deletion of referenced assets and packages Weixin HTML + XHS Carousel locally', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Studio' })).active

  // Package Weixin editorial HTML + white-theme PNG cover (never triggers browser or publish)
  let browserCalls = 0
  f.ports.session = async () => {
    browserCalls += 1
    throw new Error('browser should not be called')
  }

  const wx = await f.call('assets.packageWeixin', {
    brand,
    title: 'Field Notes: Cold Brew',
    subtitle: 'Harbor Roast Lab',
    body: '## Why 316 Steel\n\nZero grit after 12 hours.\n\n> Tested at 25C ambient.',
    createCover: true
  })
  assert.match(wx.html, /Field Notes: Cold Brew/)
  assert.match(wx.html, /Zero grit after 12 hours/)
  assert(wx.coverAsset)
  assert.equal(browserCalls, 0)

  // Package XHS 3:4 carousel
  const xhs = await f.call('assets.packageCarousel', {
    brand,
    title: '12h Cold Brew Test',
    body: 'Point one\nPoint two\nPoint three',
    saveCoverAsset: true
  })
  assert(xhs.slides.length >= 3)
  assert(xhs.coverAsset)

  // Attach Weixin cover to a campaign -> deletion must be blocked!
  const camp = await f.call('campaign.create', {
    brand,
    title: 'Protected Campaign',
    pillar: 'Lab',
    sourceBrief: 'Uses cover',
    assetIds: [wx.coverAsset.id]
  })
  const listed = await f.call('assets.list', { brand })
  const coverEntry = listed.find((a) => a.id === wx.coverAsset!.id)!
  assert.equal(coverEntry.usageCount, 1)

  const refused = await f.app.dispatch({
    v: 1,
    op: 'assets.delete',
    data: { brand, id: wx.coverAsset.id }
  })
  assert.deepEqual(refused, { ok: false, error: 'stale' })

  // Delete campaign -> asset becomes unreferenced and can now be deleted cleanly
  await f.call('campaign.delete', { brand, id: camp.id })
  const deleted = await f.call('assets.delete', { brand, id: wx.coverAsset.id })
  assert.equal(deleted.deleted, wx.coverAsset.id)
})

test('FS-002 Comment Triage classifies SQLite comments offline, persists manual overrides, clusters Audience Questions and injects Playbook FAQ into reply previews', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Roast' })).active
  const acc = await f.call('account.add', {
    brand,
    platform: 'xiaohongshu',
    label: 'Harbor XHS',
    handle: 'harbor'
  })
  await f.call('account.bindBrowser', { brand, id: acc.id, instance: 'desk' })

  await f.call('playbook.save', {
    brand,
    expectedRevision: 0,
    positioning: 'Quality drinkware',
    toneTags: ['Helpful'],
    languages: ['zh-CN', 'en'],
    pillars: [],
    rules: [],
    facts: [],
    faqs: [
      {
        id: 'faq-warranty',
        title: '30-Day Seal Replacement',
        keywords: ['漏液', '换货', 'leak'],
        answer: 'Free lid and silicone gasket replacement within 30 days.',
        usedCount: 0
      }
    ]
  })

  // Seed committed SQLite watch + sample + comments directly (simulating DSphere sync)
  const db = f.app.state.db
  const watchId = randomUUID()
  const now = Date.now()
  const postUrl = 'https://www.xiaohongshu.com/explore/abc12345'
  const accRow = db.prepare('SELECT handle, label FROM accounts WHERE id=?').get(acc.id) as {
    handle: string
    label: string
  }
  const bindingHash = await import('node:crypto').then((c) =>
    c
      .createHash('sha256')
      .update(
        JSON.stringify([acc.id, 'xiaohongshu', accRow.label, accRow.handle, 'desk', '', '', '', ''])
      )
      .digest('hex')
  )
  db.prepare(
    `INSERT INTO watches(id, brand, kind, url, account, binding, engine, identity, interval, due)
     VALUES (?,?,?,?,?,?,?,?,0,NULL)`
  ).run(watchId, brand, 'post', postUrl, acc.id, bindingHash, 'codex', 'id')
  db.prepare(
    `INSERT INTO comments(watch, key, author, body, posted, firstSeen, seen)
     VALUES (?,?,?,?,?,?,0),(?,?,?,?,?,?,0),(?,?,?,?,?,?,0)`
  ).run(
    watchId,
    'k-risk',
    '@Lin',
    '高铁上漏液了怎么申请换货？',
    '08:42',
    now,
    watchId,
    'k-lead',
    '@Mina',
    '求购买链接，双瓶套装多少钱？',
    '08:30',
    now - 1000,
    watchId,
    'k-praise',
    '@Sam',
    '质感很棒，喜欢这个颜色',
    '08:10',
    now - 2000
  )

  // Offline local triage makes zero browser calls
  let browserCalls = 0
  f.ports.session = async () => {
    browserCalls += 1
    throw new Error('browser forbidden during triage')
  }
  const triaged = await f.call('triage.run', { brand })
  assert.equal(triaged.triaged, 3)
  assert.equal(browserCalls, 0)

  const listed = await f.call('triage.list', { brand })
  const byKey = new Map(listed.triages.map((x) => [x.commentKey, x]))
  assert.equal(byKey.get('k-risk')?.category, 'risk')
  assert.equal(byKey.get('k-risk')?.matchedFaqId, 'faq-warranty')
  assert.equal(byKey.get('k-lead')?.category, 'lead')
  assert.equal(byKey.get('k-praise')?.category, 'praise')
  assert(listed.clusters.length >= 1)

  // Manual override survives subsequent triage runs and restarts
  await f.call('triage.override', {
    brand,
    watchId,
    commentKey: 'k-praise',
    category: 'lead'
  })
  await f.call('triage.run', { brand })
  f.restart()
  const afterRestart = await f.call('triage.list', { brand })
  assert.equal(afterRestart.triages.find((x) => x.commentKey === 'k-praise')?.category, 'lead')

  // Audience CRM note persists locally
  await f.call('triage.saveNote', {
    brand,
    platform: 'xiaohongshu',
    author: '@Lin',
    note: 'Priority replacement shipped',
    tags: ['VIP', 'Follow-up']
  })
  const withNotes = await f.call('triage.list', { brand })
  assert.equal(withNotes.notes[0].note, 'Priority replacement shipped')

  // Verify Brand Playbook FAQ matching
  const matched = await f.call('playbook.matchFaq', {
    brand,
    text: '高铁上漏液了怎么申请换货？'
  })
  assert.equal(matched[0].id, 'faq-warranty')
})
