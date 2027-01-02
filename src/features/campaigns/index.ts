import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { operation, scope, id } from '../../main/runtime/core/operation'
import { requireThat, transaction } from '../../main/runtime/core/storage'
import { channelFor } from '../../shared/channels'
import { lintContent, playbookContextSummary, readPlaybook, type ComplianceIssue } from '../playbook'
import { engine } from '../social/engine'

export type CampaignVariant = {
  id: string
  campaignId: string
  accountId: string
  platform: string
  accountLabel: string
  accountHandle: string
  manualOnly: boolean
  sourceRevisionAtEdit: number
  sourceStale: boolean
  title: string
  body: string
  mode: 'publish' | 'draft'
  engine: string
  scheduledAt: number | null
  staggerMinutes: number
  assetIds: string[]
  manuallyEdited: boolean
  lastDeliveryId: string
  updatedAt: number
  compliance: {
    passed: boolean
    blocking: number
    warnings: number
    issues: ComplianceIssue[]
  }
}

export type CampaignItem = {
  id: string
  brand: string
  title: string
  pillar: string
  sourceBrief: string
  sourceRevision: number
  sourceUrl: string
  sessionId: string
  assetIds: string[]
  createdAt: number
  updatedAt: number
  sourceCompliance: {
    passed: boolean
    blocking: number
    warnings: number
    issues: ComplianceIssue[]
  }
  variants: CampaignVariant[]
}

function parseJson<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw)) as T
  } catch {
    return fallback
  }
}

function loadCampaigns(db: import('node:sqlite').DatabaseSync, brand: string): CampaignItem[] {
  const playbook = readPlaybook(db, brand)
  const camps = db
    .prepare('SELECT * FROM campaigns WHERE brand=? ORDER BY updated_at DESC')
    .all(brand) as Array<Record<string, unknown>>
  const allVariants = db
    .prepare(
      `SELECT v.*, a.platform, a.label AS account_label, a.handle AS account_handle
       FROM campaign_variants v
       JOIN accounts a ON a.brand=v.brand AND a.id=v.account_id
       WHERE v.brand=?
       ORDER BY v.updated_at ASC`
    )
    .all(brand) as Array<Record<string, unknown>>

  const byCampaign = new Map<string, Array<Record<string, unknown>>>()
  for (const row of allVariants) {
    const cid = String(row.campaign_id)
    const list = byCampaign.get(cid) ?? []
    list.push(row)
    byCampaign.set(cid, list)
  }

  return camps.map((c) => {
    const campId = String(c.id)
    const sourceRevision = Number(c.source_revision)
    const title = String(c.title)
    const sourceBrief = String(c.source_brief)
    const rows = byCampaign.get(campId) ?? []
    const variants: CampaignVariant[] = rows.map((v) => {
      const platform = String(v.platform)
      const ch = channelFor(platform)
      const manualOnly = !ch || !!ch.manual
      const vTitle = String(v.title)
      const vBody = String(v.body)
      return {
        id: String(v.id),
        campaignId: campId,
        accountId: String(v.account_id),
        platform,
        accountLabel: String(v.account_label),
        accountHandle: String(v.account_handle),
        manualOnly,
        sourceRevisionAtEdit: Number(v.source_revision_at_edit),
        sourceStale: Number(v.source_revision_at_edit) < sourceRevision,
        title: vTitle,
        body: vBody,
        mode: v.mode === 'draft' ? 'draft' : 'publish',
        engine: String(v.engine),
        scheduledAt:
          v.scheduled_at === null || v.scheduled_at === undefined ? null : Number(v.scheduled_at),
        staggerMinutes: Number(v.stagger_minutes ?? 0),
        assetIds: parseJson<string[]>(v.asset_ids_json, []),
        manuallyEdited: Boolean(v.manually_edited),
        lastDeliveryId: String(v.last_delivery_id ?? ''),
        updatedAt: Number(v.updated_at),
        compliance: lintContent(playbook, platform, vTitle, vBody)
      }
    })
    return {
      id: campId,
      brand,
      title,
      pillar: String(c.pillar),
      sourceBrief,
      sourceRevision,
      sourceUrl: String(c.source_url),
      sessionId: String(c.session_id),
      assetIds: parseJson<string[]>(c.asset_ids_json, []),
      createdAt: Number(c.created_at),
      updatedAt: Number(c.updated_at),
      sourceCompliance: lintContent(playbook, '', title, sourceBrief),
      variants
    }
  })
}

export const campaignOps = {
  'campaign.list': operation(z.strictObject(scope), (c, { brand }) => loadCampaigns(c.db, brand)),

  'campaign.create': operation(
    z.strictObject({
      ...scope,
      title: z.string().trim().min(1).max(160),
      pillar: z.string().trim().max(80).default(''),
      sourceBrief: z.string().max(30000).default(''),
      sourceUrl: z.string().max(2048).default(''),
      sessionId: z.string().max(64).default(''),
      assetIds: z.array(id).max(16).default([]),
      accountIds: z.array(id).max(20).default([])
    }),
    (c, input) => {
      const now = Date.now()
      const campId = randomUUID()
      transaction(c.db, () => {
        for (const assetId of input.assetIds) {
          requireThat(
            c.db.prepare('SELECT 1 FROM assets WHERE brand=? AND id=?').get(input.brand, assetId),
            'forbidden'
          )
        }
        c.db
          .prepare(
            `INSERT INTO campaigns
            (id, brand, title, pillar, source_brief, source_revision, source_url, session_id, asset_ids_json, created_at, updated_at)
            VALUES (?,?,?,?,?,1,?,?,?,?,?)`
          )
          .run(
            campId,
            input.brand,
            input.title,
            input.pillar,
            input.sourceBrief,
            input.sourceUrl,
            input.sessionId,
            JSON.stringify(input.assetIds),
            now,
            now
          )
        for (const accountId of input.accountIds) {
          const acc = c.db
            .prepare('SELECT platform FROM accounts WHERE brand=? AND id=?')
            .get(input.brand, accountId) as { platform: string } | undefined
          requireThat(acc, 'forbidden')
          const ch = channelFor(acc.platform)
          const initialTitle = ch && ch.title > 0 ? input.title.slice(0, ch.title) : ''
          const initialBody = input.sourceBrief.slice(0, ch ? ch.limit : 2000)
          c.db
            .prepare(
              `INSERT INTO campaign_variants
              (id, brand, campaign_id, account_id, source_revision_at_edit, title, body, mode, engine, scheduled_at, stagger_minutes, asset_ids_json, manually_edited, last_delivery_id, updated_at)
              VALUES (?,?,?,?,1,?,?,'publish','',NULL,0,?,0,'',?)`
            )
            .run(
              randomUUID(),
              input.brand,
              campId,
              accountId,
              initialTitle,
              initialBody,
              JSON.stringify(input.assetIds),
              now
            )
        }
      })
      c.changed()
      return loadCampaigns(c.db, input.brand).find((x) => x.id === campId)!
    }
  ),

  'campaign.updateSource': operation(
    z.strictObject({
      ...scope,
      id,
      expectedRevision: z.number().int().positive(),
      title: z.string().trim().min(1).max(160),
      pillar: z.string().trim().max(80),
      sourceBrief: z.string().max(30000),
      assetIds: z.array(id).max(16).optional()
    }),
    (c, input) => {
      const now = Date.now()
      transaction(c.db, () => {
        const row = c.db
          .prepare('SELECT source_revision, asset_ids_json FROM campaigns WHERE brand=? AND id=?')
          .get(input.brand, input.id) as { source_revision: number; asset_ids_json: string } | undefined
        requireThat(row, 'forbidden')
        requireThat(Number(row.source_revision) === input.expectedRevision, 'stale')
        if (input.assetIds) {
          for (const assetId of input.assetIds) {
            requireThat(
              c.db.prepare('SELECT 1 FROM assets WHERE brand=? AND id=?').get(input.brand, assetId),
              'forbidden'
            )
          }
        }
        // Increment source_revision. Never overwrite manually edited child variants!
        c.db
          .prepare(
            `UPDATE campaigns
             SET title=?, pillar=?, source_brief=?, source_revision=source_revision+1,
                 asset_ids_json=?, updated_at=?
             WHERE brand=? AND id=?`
          )
          .run(
            input.title,
            input.pillar,
            input.sourceBrief,
            input.assetIds ? JSON.stringify(input.assetIds) : row.asset_ids_json,
            now,
            input.brand,
            input.id
          )
      })
      c.changed()
      return loadCampaigns(c.db, input.brand).find((x) => x.id === input.id)!
    }
  ),

  'campaign.saveVariant': operation(
    z.strictObject({
      ...scope,
      campaignId: id,
      accountId: id,
      title: z.string().max(240),
      body: z.string().max(30000),
      mode: z.enum(['publish', 'draft']).default('publish'),
      engine: z.string().max(120).default(''),
      scheduledAt: z.number().int().positive().nullable().optional(),
      staggerMinutes: z.number().int().min(0).max(1440).default(0),
      assetIds: z.array(id).max(16).optional(),
      manuallyEdited: z.boolean().default(true)
    }),
    (c, input) => {
      const now = Date.now()
      transaction(c.db, () => {
        const camp = c.db
          .prepare('SELECT source_revision, asset_ids_json FROM campaigns WHERE brand=? AND id=?')
          .get(input.brand, input.campaignId) as
          { source_revision: number; asset_ids_json: string } | undefined
        requireThat(camp, 'forbidden')
        const acc = c.db
          .prepare('SELECT id FROM accounts WHERE brand=? AND id=?')
          .get(input.brand, input.accountId)
        requireThat(acc, 'forbidden')
        if (input.assetIds) {
          for (const assetId of input.assetIds) {
            requireThat(
              c.db.prepare('SELECT 1 FROM assets WHERE brand=? AND id=?').get(input.brand, assetId),
              'forbidden'
            )
          }
        }
        const existing = c.db
          .prepare(
            'SELECT id, asset_ids_json, scheduled_at FROM campaign_variants WHERE brand=? AND campaign_id=? AND account_id=?'
          )
          .get(input.brand, input.campaignId, input.accountId) as
          { id: string; asset_ids_json: string; scheduled_at: number | null } | undefined
        const assetsJson = input.assetIds
          ? JSON.stringify(input.assetIds)
          : existing
            ? existing.asset_ids_json
            : camp.asset_ids_json
        const sched =
          input.scheduledAt === undefined ? (existing ? existing.scheduled_at : null) : input.scheduledAt
        if (existing) {
          c.db
            .prepare(
              `UPDATE campaign_variants
               SET source_revision_at_edit=?, title=?, body=?, mode=?, engine=?,
                   scheduled_at=?, stagger_minutes=?, asset_ids_json=?, manually_edited=?, updated_at=?
               WHERE brand=? AND id=?`
            )
            .run(
              Number(camp.source_revision),
              input.title,
              input.body,
              input.mode,
              input.engine,
              sched,
              input.staggerMinutes,
              assetsJson,
              Number(input.manuallyEdited),
              now,
              input.brand,
              existing.id
            )
        } else {
          c.db
            .prepare(
              `INSERT INTO campaign_variants
              (id, brand, campaign_id, account_id, source_revision_at_edit, title, body, mode, engine, scheduled_at, stagger_minutes, asset_ids_json, manually_edited, last_delivery_id, updated_at)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'',?)`
            )
            .run(
              randomUUID(),
              input.brand,
              input.campaignId,
              input.accountId,
              Number(camp.source_revision),
              input.title,
              input.body,
              input.mode,
              input.engine,
              sched,
              input.staggerMinutes,
              assetsJson,
              Number(input.manuallyEdited),
              now
            )
        }
        c.db
          .prepare('UPDATE campaigns SET updated_at=? WHERE brand=? AND id=?')
          .run(now, input.brand, input.campaignId)
      })
      c.changed()
      return loadCampaigns(c.db, input.brand).find((x) => x.id === input.campaignId)!
    }
  ),

  'campaign.delete': operation(z.strictObject({ ...scope, id }), (c, { brand, id: campId }) => {
    const exists = c.db.prepare('SELECT 1 FROM campaigns WHERE brand=? AND id=?').get(brand, campId)
    requireThat(exists, 'forbidden')
    c.db.prepare('DELETE FROM campaigns WHERE brand=? AND id=?').run(brand, campId)
    c.changed()
    return { deleted: campId }
  }),

  // AI-assisted 1-to-N native adaptation (never opens browser, never publishes, requires approval).
  'campaign.adapt': operation(
    z.strictObject({
      ...scope,
      campaignId: id,
      accountId: id,
      engine: z.string().min(1).max(120)
    }),
    async (c, { brand, campaignId, accountId, engine: engineKey }) => {
      const camp = loadCampaigns(c.db, brand).find((x) => x.id === campaignId)
      requireThat(camp, 'forbidden')
      const acc = c.db
        .prepare('SELECT id, platform, label, handle FROM accounts WHERE brand=? AND id=?')
        .get(brand, accountId) as
        { id: string; platform: string; label: string; handle: string } | undefined
      requireThat(acc, 'forbidden')
      const playbook = readPlaybook(c.db, brand)
      const ch = channelFor(acc.platform)
      const selected = await engine(c, brand, engineKey)
      const contextText = playbookContextSummary(playbook)

      requireThat(
        await c.ports.approve({
          purpose: 'reply-draft',
          platform: acc.platform,
          target: acc.label,
          engine: selected.destination,
          engineKey,
          destination: selected.destination,
          description: `Adapt campaign "${camp.title}" for ${acc.label} (${acc.platform}) using Brand Playbook v${playbook.revision}`,
          summary: {
            source: camp.sourceBrief.slice(0, 600),
            preview: contextText.slice(0, 600)
          }
        }),
        'canceled'
      )

      const prompt = [
        `Adapt the campaign brief below into a native post for platform "${acc.platform}" (account "${acc.label}").`,
        ch && ch.title > 0
          ? `Title max ${ch.title} chars. Body max ${ch.limit} chars.`
          : `No separate title required (return empty title). Body max ${ch ? ch.limit : 1000} chars.`,
        'Follow the Brand Playbook strictly and never include forbidden terms.',
        'Return valid JSON only: {"title":"...","body":"..."}. No markdown fences.',
        JSON.stringify({
          playbook: contextText,
          campaignTitle: camp.title,
          pillar: camp.pillar,
          sourceBrief: camp.sourceBrief
        })
      ].join('\n')

      const raw = (await selected.ask(prompt)).trim()
      let title = ch && ch.title > 0 ? camp.title.slice(0, ch.title) : ''
      let body = raw
      try {
        const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
        const parsed = JSON.parse(cleaned) as { title?: unknown; body?: unknown }
        if (typeof parsed.title === 'string') title = parsed.title.trim()
        if (typeof parsed.body === 'string' && parsed.body.trim()) body = parsed.body.trim()
      } catch {
        // Fallback to plain text body if model returned prose
      }
      if (ch && ch.title > 0) title = title.slice(0, ch.title)
      if (ch) body = body.slice(0, ch.limit)
      const lint = lintContent(playbook, acc.platform, title, body)
      return { title, body, compliance: lint }
    }
  ),

  // Validates compliance + manual-only exclusion + creates immutable draft revisions ready for
  // existing `delivery.approveBatch` (enforcing DSphere + selected-engine invariant) OR manual export.
  'campaign.stageBatch': operation(
    z.strictObject({
      ...scope,
      campaignId: id,
      accountIds: z.array(id).min(1).max(20),
      baseScheduledAt: z.number().int().positive().nullable().default(null),
      staggerMinutes: z.number().int().min(0).max(1440).default(0)
    }),
    (c, { brand, campaignId, accountIds, baseScheduledAt, staggerMinutes }) => {
      const camp = loadCampaigns(c.db, brand).find((x) => x.id === campaignId)
      requireThat(camp, 'forbidden')
      const now = Date.now()

      const staged: Array<{
        accountId: string
        platform: string
        manualOnly: boolean
        docId: string
        revision: number
        title: string
        body: string
        mode: 'publish' | 'draft'
        engine: string
        scheduledAt: number | null
        assetIds: string[]
      }> = []

      const blocked: Array<{ accountId: string; platform: string; reason: string }> = []

      transaction(c.db, () => {
        let automatedIndex = 0
        for (const accountId of accountIds) {
          const variant = camp.variants.find((v) => v.accountId === accountId)
          requireThat(variant, 'invalid')

          // Deterministic pre-flight compliance gate: block approval if forbidden terms/limits fail
          if (!variant.compliance.passed) {
            blocked.push({
              accountId,
              platform: variant.platform,
              reason:
                variant.compliance.issues.find((i) => i.severity === 'block')?.message || 'compliance'
            })
            continue
          }
          if (!variant.body.trim()) {
            blocked.push({ accountId, platform: variant.platform, reason: 'empty' })
            continue
          }

          const docId = randomUUID()
          c.db
            .prepare('INSERT INTO documents(id, brand, source, account) VALUES(?,?,NULL,?)')
            .run(docId, brand, accountId)
          c.db
            .prepare(
              'INSERT INTO revisions(brand, id, revision, title, body, updated, attachments, reminder) VALUES(?,?,1,?,?,?,?,?)'
            )
            .run(
              brand,
              docId,
              variant.title,
              variant.body,
              now,
              JSON.stringify(variant.assetIds),
              variant.scheduledAt
            )

          const computedSchedule = variant.manualOnly
            ? null
            : (variant.scheduledAt ??
              (baseScheduledAt ? baseScheduledAt + automatedIndex * staggerMinutes * 60_000 : null))
          if (!variant.manualOnly) automatedIndex += 1

          staged.push({
            accountId,
            platform: variant.platform,
            manualOnly: variant.manualOnly,
            docId,
            revision: 1,
            title: variant.title,
            body: variant.body,
            mode: variant.mode,
            engine: variant.engine,
            scheduledAt: computedSchedule,
            assetIds: variant.assetIds
          })
        }
      })
      c.changed()
      return { staged, blocked }
    }
  )
}
