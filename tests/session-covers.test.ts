import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import {
  COVER_PRESETS,
  bestCoverForPlatform,
  coverRatioMatches,
  inferCoverPreset,
  parseImageDimensions,
  primaryCoverPreset
} from '../src/shared/covers'
import { invocation } from '../src/features/setup/launch'
import { fixture } from './support'

// Build a minimal valid PNG header with arbitrary width x height for dimension & cover tests
function makePng(width: number, height: number): Uint8Array {
  const buf = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0)
  buf.writeUInt32BE(13, 8)
  buf.write('IHDR', 12, 'ascii')
  buf.writeUInt32BE(width, 16)
  buf.writeUInt32BE(height, 20)
  buf[24] = 8
  buf[25] = 6
  return new Uint8Array(buf)
}

test('cover presets match marketing video specs and auto-match platforms by resolution & ratio', () => {
  assert.equal(COVER_PRESETS.length, 18)
  assert.equal(primaryCoverPreset('weixin-official').id, 'wechat-article-2x')
  assert.equal(primaryCoverPreset('xiaohongshu').id, 'portrait-3x4')
  assert.equal(primaryCoverPreset('douyin').id, 'vertical-fhd')
  assert.equal(primaryCoverPreset('youtube').id, 'landscape-4k')

  const wxPng = makePng(1800, 766)
  const xhsPng = makePng(1080, 1440)
  const dyPng = makePng(1080, 1920)
  assert.deepEqual(parseImageDimensions(wxPng, 'image/png'), { width: 1800, height: 766 })
  assert.equal(inferCoverPreset(1800, 766).id, 'wechat-article-2x')
  assert.equal(inferCoverPreset(1080, 1440).id, 'portrait-3x4')
  assert.equal(inferCoverPreset(1080, 1920).id, 'vertical-fhd')
  assert(coverRatioMatches(900, 383, 1800, 766))
  assert(!coverRatioMatches(1080, 1440, 1800, 766))

  const covers = [
    { id: 'c1', presetId: 'wechat-article-2x', width: 1800, height: 766 },
    { id: 'c2', presetId: 'portrait-3x4', width: 1080, height: 1440 },
    { id: 'c3', presetId: 'vertical-fhd', width: 1080, height: 1920 }
  ]
  assert.equal(bestCoverForPlatform('weixin-official', covers)?.id, 'c1')
  assert.equal(bestCoverForPlatform('xiaohongshu', covers)?.id, 'c2')
  assert.equal(bestCoverForPlatform('douyin', covers)?.id, 'c3')
})

test('content session supports per-resolution covers, promotion, generation, and per-target batch publishing', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Cover Studio' })).active
  f.ports.agentPaths = async () => [process.execPath]
  f.ports.approve = async () => true
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: 'inst-1', name: 'Main' }] })

  const wxRemote = {
    accountId: 'wx-cover-1',
    appId: 'app-wx',
    appName: '微信公众号',
    accountName: 'Brand Weixin',
    enabled: true,
    allowedActions: ['get', 'open']
  }
  const xhsRemote = {
    accountId: 'xhs-cover-1',
    appId: 'app-xhs',
    appName: '小红书',
    accountName: 'Brand XHS',
    enabled: true,
    allowedActions: ['get', 'open']
  }
  f.ports.work = async (_, __, op, args) => {
    if (op === 'get') {
      const rec = args.accountId === 'wx-cover-1' ? wxRemote : xhsRemote
      return { account: rec, remark: '' }
    }
    return { records: [wxRemote, xhsRemote], total: 2 }
  }
  const wxAccount = await f.call('work.import', {
    brand,
    instance: 'inst-1',
    appId: 'app-wx',
    accountId: 'wx-cover-1',
    accountName: 'Brand Weixin',
    handle: 'brand_wx'
  })
  const xhsAccount = await f.call('work.import', {
    brand,
    instance: 'inst-1',
    appId: 'app-xhs',
    accountId: 'xhs-cover-1',
    accountName: 'Brand XHS',
    handle: 'brand_xhs'
  })

  // Verify Codex non-interactive invocation disables sleep_tool and interactive approvals
  const codexArgs = invocation('codex', 'gpt-6.3-astra', 'low').args
  assert(codexArgs.includes('approval_policy="never"'))
  assert(codexArgs.includes('features.sleep_tool=false'))

  // Create session with an agent-generated poster image
  let coverGenEffort: string | undefined
  let coverGenPrompt = ''
  f.ports.planAgent = async (_signal, launch, prompt) => {
    if (prompt.includes('Target cover preset: wechat-article-2x')) {
      coverGenEffort = launch.effort
      coverGenPrompt = prompt
      launch.onArtifact?.({ name: 'wx-cover.png', mime: 'image/png', bytes: makePng(1800, 766) })
      return 'Generated 1800x766 WeChat cover.'
    }
    if (prompt.includes('Prepare a finished social post')) {
      return JSON.stringify({ title: 'Multi-platform Launch', body: 'Ready for publication.' })
    }
    launch.onArtifact?.({ name: 'xhs-poster.png', mime: 'image/png', bytes: makePng(1080, 1440) })
    return '# Multi-platform Launch\n\nComplete product launch guide.'
  }

  const created = await f.call('content.chatSend', {
    brand,
    engine: 'codex',
    message: 'Write launch guide and poster'
  })
  const posterFile = created.files[0]
  assert(posterFile)

  // 1. Promote the 1080x1440 poster artifact to the portrait-3x4 cover slot
  const afterPromote = await f.call('content.chatPromoteCover', {
    brand,
    sessionId: created.session.id,
    fileId: posterFile.id,
    presetId: 'portrait-3x4'
  })
  assert.equal(afterPromote.covers.length, 1)
  const xhsCover = afterPromote.covers[0]
  assert.equal(xhsCover.presetId, 'portrait-3x4')
  assert.equal(xhsCover.width, 1080)
  assert.equal(xhsCover.height, 1440)
  assert(xhsCover.previewUrl?.startsWith('data:image/png;base64,'))
  assert(existsSync(xhsCover.path))

  // 2. Generate and tune a cover directly inside chat via content.chatSend({ coverPresetId })
  const afterChatCover = await f.call('content.chatSend', {
    brand,
    sessionId: created.session.id,
    engine: 'codex',
    effort: 'high',
    coverPresetId: 'wechat-article-2x',
    message: 'Generate a 1800x766 WeChat wide cover with bold typography'
  })
  assert.equal(coverGenEffort, 'low')
  assert.match(coverGenPrompt, /Do NOT ask clarifying questions/i)
  assert.match(coverGenPrompt, /wechat-article-2x/)
  const wxInlineFile = afterChatCover.files.find((x) => x.name.includes('wechat-article-2x'))!
  assert(wxInlineFile)
  assert.equal(wxInlineFile.width, 1800)
  assert.equal(wxInlineFile.height, 766)
  // User tunes in chat, then finalizes the chosen iteration as the WeChat cover
  const afterGen = await f.call('content.chatPromoteCover', {
    brand,
    sessionId: created.session.id,
    fileId: wxInlineFile.id,
    presetId: 'wechat-article-2x'
  })
  assert.equal(afterGen.covers.length, 2)
  const wxCover = afterGen.covers.find((c) => c.presetId === 'wechat-article-2x')!
  assert(wxCover)
  assert.equal(wxCover.width, 1800)
  assert.equal(wxCover.height, 766)
  assert.equal(wxCover.source, 'generated')

  // 3. Batch publish to Weixin & Xiaohongshu with distinct platform covers per target
  const batch = await f.call('delivery.approveBatch', {
    brand,
    sessionId: created.session.id,
    artifactIds: ['draft:' + created.messages.find((m) => m.role === 'assistant')!.id],
    attachments: [],
    audience: 'public',
    permitted: true,
    targets: [
      {
        account: wxAccount,
        engine: 'codex',
        instance: 'inst-1',
        mode: 'publish',
        due: Date.now() + 3600000,
        coverId: wxCover.id
      },
      {
        account: xhsAccount,
        engine: 'codex',
        instance: 'inst-1',
        mode: 'publish',
        due: Date.now() + 3600000,
        coverId: xhsCover.id
      }
    ]
  })
  assert.equal(batch.jobs.length, 2)
  // Verify each platform's delivery revision received its own distinct cover asset
  const wxJob = batch.jobs.find((j) => j.account === wxAccount)!
  const xhsJob = batch.jobs.find((j) => j.account === xhsAccount)!
  const getAttachmentNames = (deliveryId: string) => {
    const row = f.app.state.db
      .prepare(
        `SELECT r.attachments FROM deliveries d JOIN revisions r ON r.id=d.doc AND r.revision=d.revision WHERE d.id=?`
      )
      .get(deliveryId) as { attachments: string }
    const ids = JSON.parse(row.attachments) as string[]
    return ids.map(
      (assetId) =>
        (f.app.state.db.prepare('SELECT name FROM assets WHERE id=?').get(assetId) as { name: string })
          .name
    )
  }
  assert.deepEqual(getAttachmentNames(wxJob.id), ['wechat-article-2x-wx-cover.png'])
  assert.deepEqual(getAttachmentNames(xhsJob.id), ['xhs-poster.png'])

  // 4. Reject forged coverId
  const forged = await f.app.dispatch({
    v: 1,
    op: 'delivery.approveBatch',
    data: {
      brand,
      sessionId: created.session.id,
      attachments: [],
      audience: 'public',
      permitted: true,
      targets: [
        {
          account: wxAccount,
          engine: 'codex',
          instance: 'inst-1',
          mode: 'publish',
          due: Date.now() + 3600000,
          coverId: '00000000-0000-4000-8000-000000000000'
        }
      ]
    }
  })
  assert.deepEqual(forged, { ok: false, error: 'forbidden' })

  // 5. content.chatList surfaces the latest designed cover thumbnail (and updates when removed)
  const listedBeforeRemove = await f.call('content.chatList', { brand })
  const summaryBefore = listedBeforeRemove.find((s) => s.id === created.session.id)!
  assert.equal(summaryBefore.coverCount, 2)
  assert.equal(summaryBefore.coverName, wxCover.name)
  assert.match(summaryBefore.coverPreviewUrl || '', /^data:image\/png;base64,/)

  // 6. Remove cover cleans up disk and SQLite, and chatList falls back to the remaining cover
  const afterRemove = await f.call('content.chatRemoveCover', {
    brand,
    sessionId: created.session.id,
    coverId: wxCover.id
  })
  assert.equal(afterRemove.covers.length, 1)
  assert(!existsSync(wxCover.path))
  const listedAfterRemove = await f.call('content.chatList', { brand })
  const summaryAfter = listedAfterRemove.find((s) => s.id === created.session.id)!
  assert.equal(summaryAfter.coverName, xhsCover.name)
  assert.match(summaryAfter.coverPreviewUrl || '', /^data:image\/png;base64,/)
})
