import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixture } from './support'

test('FS-002 Brand Playbook enforces optimistic revisions, deterministic compliance lint and restart persistence', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Harbor Roast' })).active

  const initial = await f.call('playbook.get', { brand })
  assert.equal(initial.revision, 0)

  const saved = await f.call('playbook.save', {
    brand,
    expectedRevision: 0,
    positioning: 'Urban commuters who care about specialty cold brew.',
    toneTags: ['Warm', 'Zero hype'],
    languages: ['zh-CN', 'en'],
    pillars: [{ id: 'lab', name: 'Product Lab Test', targetPct: 50, color: '#4176e6' }],
    rules: [
      {
        id: 'r1',
        category: 'ad-law',
        phrase: '最保冷',
        replacement: '长效保冷',
        platforms: ['xiaohongshu', 'douyin'],
        severity: 'block'
      }
    ],
    facts: [{ id: 'f1', label: 'Capacity', value: '480 ml', verifiedAt: '2027-01-02' }],
    faqs: [
      {
        id: 'faq4',
        title: '30-Day Leak Warranty',
        keywords: ['漏液', '换货', 'leak'],
        answer: '30-day unconditional free lid & gasket replacement.',
        usedCount: 0
      }
    ]
  })
  assert.equal(saved.revision, 1)

  // Stale revision rejected
  const stale = await f.app.dispatch({
    v: 1,
    op: 'playbook.save',
    data: {
      brand,
      expectedRevision: 0,
      positioning: saved.positioning,
      toneTags: saved.toneTags,
      languages: saved.languages,
      pillars: saved.pillars,
      rules: saved.rules,
      facts: saved.facts,
      faqs: saved.faqs
    }
  })
  assert.deepEqual(stale, { ok: false, error: 'stale' })

  // Deterministic compliance check catches forbidden phrase before any AI/browser call
  const blocked = await f.call('playbook.lint', {
    brand,
    platform: 'xiaohongshu',
    title: '早高峰冷萃实测',
    body: '这是市面上最保冷的便携瓶'
  })
  assert.equal(blocked.passed, false)
  assert.equal(blocked.blocking, 1)
  assert.equal(blocked.issues[0].replacement, '长效保冷')

  // Restart persistence
  f.restart()
  const reloaded = await f.call('playbook.get', { brand })
  assert.equal(reloaded.revision, 1)
  assert.equal(reloaded.faqs[0].title, '30-Day Leak Warranty')
})

test('FS-002 Campaigns 1-to-N preserves manual edits on source update, blocks non-compliant channels, and isolates manual X export', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Harbor' })).active
  const xhs = await f.call('account.add', { brand, platform: 'xiaohongshu', label: 'Harbor XHS' })
  const douyin = await f.call('account.add', { brand, platform: 'douyin', label: 'Harbor Douyin' })
  const xAcc = await f.call('account.add', { brand, platform: 'x', label: '@HarborGlobal' })

  await f.call('playbook.save', {
    brand,
    expectedRevision: 0,
    positioning: 'Craft bottles',
    toneTags: ['Grounded'],
    languages: ['zh-CN', 'en'],
    pillars: [{ id: 'launch', name: 'Product Launch', targetPct: 40, color: '#4176e6' }],
    rules: [
      {
        id: 'ad-1',
        category: 'ad-law',
        phrase: '全网第一',
        replacement: '口碑热销',
        platforms: ['xiaohongshu', 'douyin'],
        severity: 'block'
      }
    ],
    facts: [],
    faqs: []
  })

  const created = await f.call('campaign.create', {
    brand,
    title: 'Cold-Brew Launch',
    pillar: 'Product Launch',
    sourceBrief: '12-hour double-wall chilled bottle for morning commuters.',
    accountIds: [xhs.id, douyin.id, xAcc.id]
  })
  assert.equal(created.variants.length, 3)

  // Manually edit XHS with a forbidden word, and Douyin cleanly
  await f.call('campaign.saveVariant', {
    brand,
    campaignId: created.id,
    accountId: xhs.id,
    title: '早起冷萃实测',
    body: '全网第一便携冷萃瓶实测',
    mode: 'publish',
    engine: 'codex',
    manuallyEdited: true
  })
  const clip = join(f.dir, 'clip.mp4')
  writeFileSync(clip, Buffer.from('00000018667479706d70343200000000', 'hex'))
  f.ports.selectMedia = async () => clip
  const video = (await f.call('media.import', { brand }))!
  await f.call('campaign.saveVariant', {
    brand,
    campaignId: created.id,
    accountId: douyin.id,
    assetIds: [video.id],
    title: '',
    body: '38秒码头实测12小时保冷',
    mode: 'publish',
    engine: 'codex',
    manuallyEdited: true
  })
  await f.call('campaign.saveVariant', {
    brand,
    campaignId: created.id,
    accountId: xAcc.id,
    title: '',
    body: '12h chilled double-wall bottle tested on the 06:15 harbor ferry.',
    mode: 'publish',
    engine: '',
    manuallyEdited: true
  })

  // Update source brief: must NOT overwrite manual edits, must flag sourceStale=true
  const updated = await f.call('campaign.updateSource', {
    brand,
    id: created.id,
    expectedRevision: 1,
    title: 'Cold-Brew Launch v2',
    pillar: 'Product Launch',
    sourceBrief: 'Updated master brief with 316 filter note.'
  })
  assert.equal(updated.sourceRevision, 2)
  const xhsVariant = updated.variants.find((v) => v.accountId === xhs.id)!
  assert.equal(xhsVariant.body, '全网第一便携冷萃瓶实测')
  assert.equal(xhsVariant.sourceStale, true)
  assert.equal(xhsVariant.compliance.passed, false)

  // Batch staging blocks non-compliant XHS, stages compliant Douyin & marks X manualOnly
  const baseTime = Date.now() + 3600_000
  const staged = await f.call('campaign.stageBatch', {
    brand,
    campaignId: created.id,
    accountIds: [xhs.id, douyin.id, xAcc.id],
    baseScheduledAt: baseTime,
    staggerMinutes: 15
  })
  assert.equal(staged.blocked.length, 1)
  assert.equal(staged.blocked[0].accountId, xhs.id)
  assert.equal(staged.staged.length, 2)

  const stagedDouyin = staged.staged.find((s) => s.accountId === douyin.id)!
  const stagedX = staged.staged.find((s) => s.accountId === xAcc.id)!
  assert.equal(stagedDouyin.manualOnly, false)
  assert.equal(stagedDouyin.scheduledAt, baseTime)
  assert.equal(stagedX.manualOnly, true)
  assert.equal(stagedX.scheduledAt, null)

  // Separate manual export for X produces a readable package without creating any delivery
  const outDir = mkdtempSync(join(tmpdir(), 'fs002-export-'))
  f.ports.selectFolder = async () => outDir
  const exp = await f.call('export.prepare', {
    brand,
    id: stagedX.docId,
    revision: stagedX.revision
  })
  assert(exp)
  const exportedFolder = readdirSync(outDir).find((n) => n.startsWith('FreeSocial-'))!
  const md = readFileSync(join(outDir, exportedFolder, 'post.md'), 'utf8')
  assert.match(md, /06:15 harbor ferry/)
})
