import { citation, attachCitations, checkCitations } from '../triage/citations'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { operation, scope, id } from '../../main/runtime/core/operation'
import { Issue, requireThat, transaction } from '../../main/runtime/core/storage'
import type { Code } from '../../shared/types'
import { readPlaybook } from '../playbook'
import {
  type PreparedDelivery,
  prepareDelivery,
  recordDelivery,
  reviewTarget,
  runDelivery
} from '../social'
import { engineId } from '../social/engine'
import { approveAdaptation } from './adapt'
import { readSource, storeMedia } from './source'
import {
  MAX_BODY,
  MAX_TITLE,
  PENDING,
  accountFor,
  assetRefs,
  checkVariant,
  insertCampaign,
  insertVariant,
  loadCampaign,
  loadCampaigns,
  releaseSnapshots,
  snapshot,
  type CampaignVariant
} from './store'

export type { CampaignItem, CampaignVariant } from './store'

const mode = z.enum(['publish', 'draft'])
const fingerprint = z.string().length(64)
const assets = z.array(id).max(16)
const accounts = z
  .array(id)
  .max(20)
  .refine((list) => new Set(list).size === list.length)
const defaults = {
  mode: mode.default('publish'),
  engine: z.string().max(120).default(''),
  scheduledAt: z.number().int().positive().nullable().default(null)
}
const target = z.strictObject({
  accountId: id,
  fingerprint,
  engine: engineId,
  instance: z.string().min(1).max(180),
  mode,
  due: z.number().int().positive().nullable()
})

function approvable(v: CampaignVariant | undefined, t: z.infer<typeof target>) {
  requireThat(v, 'invalid')
  requireThat(!v.manualOnly, 'unsupported')
  requireThat(!v.locked, 'delivery-locked')
  requireThat(v.fingerprint === t.fingerprint, 'stale')
  const blocking = v.compliance.issues.filter((i) => i.severity === 'block')
  requireThat(
    !blocking.some((i) => i.category !== 'limit' && i.category !== 'media'),
    'compliance-blocked'
  )
  requireThat(!blocking.length)
  requireThat(!(t.mode === 'draft' && v.alreadyDrafted), 'duplicate')
  requireThat(t.due === null || t.due > Date.now(), 'schedule-past')
  return v
}

export const campaignOps = {
  'campaign.list': operation(z.strictObject(scope), (c, { brand }) => loadCampaigns(c.db, brand)),

  'campaign.create': operation(
    z.strictObject({
      ...scope,
      title: z.string().trim().min(1).max(160),
      pillar: z.string().trim().max(80).default(''),
      sourceBrief: z.string().max(MAX_BODY).default(''),
      sourceUrl: z.string().max(2048).default(''),
      citations: z.array(citation).max(5).default([]),
      sessionId: z.string().max(64).default(''),
      assetIds: assets.default([]),
      accountIds: accounts.default([]),
      ...defaults
    }),
    (c, input) => {
      const campId = transaction(c.db, () => {
        const media = assetRefs(c.db, input.brand, input.assetIds)
        const campaignId = insertCampaign(c.db, input)
        attachCitations(c.db, input.brand, campaignId, input.citations)
        for (const accountId of input.accountIds)
          insertVariant(c.db, {
            ...input,
            campaignId,
            accountId,
            sourceRevision: 1,
            body: input.sourceBrief,
            assets: media
          })
        return campaignId
      })
      c.changed()
      return loadCampaign(c.db, input.brand, campId)
    }
  ),

  // Local only: copies chat content into a campaign for review.
  'campaign.createFromSession': operation(
    z.strictObject({
      ...scope,
      sessionId: id,
      artifactIds: z.array(z.string().min(1).max(120)).min(1).max(40).optional(),
      targets: z
        .array(z.strictObject({ accountId: id, coverId: id.optional() }))
        .min(1)
        .max(20)
        .refine((list) => new Set(list.map((t) => t.accountId)).size === list.length),
      ...defaults
    }),
    async (c, input) => {
      const { brand } = input
      for (const t of input.targets) accountFor(c.db, brand, t.accountId)
      const source = await readSource(
        c,
        brand,
        input.sessionId,
        input.artifactIds,
        input.targets.flatMap((t) => (t.coverId ? [t.coverId] : []))
      )
      c.signal.throwIfAborted()
      requireThat(c.active === brand, 'forbidden')
      const campId = transaction(c.db, () => {
        const stored = source.media.map((m) => storeMedia(c.db, brand, m))
        const media = stored.filter((m, i) => stored.findIndex((x) => x.id === m.id) === i)
        const covers = new Map([...source.covers].map(([k, m]) => [k, storeMedia(c.db, brand, m)]))
        const campaignId = insertCampaign(c.db, {
          brand,
          title: source.title,
          sourceBrief: source.brief,
          sessionId: input.sessionId,
          assetIds: [...new Set([...media, ...covers.values()].map((m) => m.id))].slice(0, 16)
        })
        for (const t of input.targets) {
          const { rules } = accountFor(c.db, brand, t.accountId)
          insertVariant(c.db, {
            brand,
            campaignId,
            accountId: t.accountId,
            sourceRevision: 1,
            title: source.heading || source.title,
            body: rules.title ? source.body : source.fullBody,
            assets: media,
            cover: t.coverId ? covers.get(t.coverId) : undefined,
            mode: input.mode,
            engine: input.engine,
            scheduledAt: input.scheduledAt
          })
        }
        return campaignId
      })
      c.changed()
      return loadCampaign(c.db, brand, campId)
    }
  ),

  'campaign.addAccounts': operation(
    z.strictObject({ ...scope, campaignId: id, accountIds: accounts, engine: defaults.engine }),
    (c, { brand, campaignId, accountIds, engine }) => {
      transaction(c.db, () => {
        const camp = loadCampaign(c.db, brand, campaignId)
        requireThat(camp.variants.length + accountIds.length <= 20, 'size')
        const media = assetRefs(c.db, brand, camp.assetIds)
        for (const accountId of accountIds) {
          requireThat(!camp.variants.some((v) => v.accountId === accountId), 'duplicate')
          insertVariant(c.db, {
            brand,
            campaignId,
            accountId,
            sourceRevision: camp.sourceRevision,
            title: camp.title,
            // A chat transcript is source material for adaptation, so it is not prefilled as copy.
            body: camp.sessionId ? '' : camp.sourceBrief,
            assets: media,
            engine
          })
        }
        c.db
          .prepare('UPDATE campaigns SET updated_at=? WHERE brand=? AND id=?')
          .run(Date.now(), brand, campaignId)
      })
      c.changed()
      return loadCampaign(c.db, brand, campaignId)
    }
  ),

  'campaign.updateSource': operation(
    z.strictObject({
      ...scope,
      id,
      expectedRevision: z.number().int().positive(),
      title: z.string().trim().min(1).max(160),
      pillar: z.string().trim().max(80),
      sourceBrief: z.string().max(MAX_BODY),
      assetIds: assets.optional()
    }),
    (c, input) => {
      transaction(c.db, () => {
        const camp = loadCampaign(c.db, input.brand, input.id)
        requireThat(camp.sourceRevision === input.expectedRevision, 'stale')
        if (input.assetIds) assetRefs(c.db, input.brand, input.assetIds)
        // Versions are never overwritten. They are flagged as based on an older source.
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
            JSON.stringify(input.assetIds ?? camp.assetIds),
            Date.now(),
            input.brand,
            input.id
          )
      })
      c.changed()
      return loadCampaign(c.db, input.brand, input.id)
    }
  ),

  'campaign.check': operation(
    z.strictObject({
      ...scope,
      accountId: id,
      title: z.string().max(MAX_TITLE),
      body: z.string().max(MAX_BODY),
      assetIds: assets
    }),
    (c, { brand, accountId, title, body, assetIds }) => {
      const acc = accountFor(c.db, brand, accountId)
      return checkVariant(
        readPlaybook(c.db, brand),
        acc.platform,
        acc.rules,
        title,
        body,
        assetRefs(c.db, brand, assetIds).map((a) => a.mime)
      )
    }
  ),

  'campaign.saveVariant': operation(
    z.strictObject({
      ...scope,
      campaignId: id,
      accountId: id,
      expected: fingerprint.optional(),
      title: z.string().max(MAX_TITLE),
      body: z.string().max(MAX_BODY),
      mode: mode.default('publish'),
      engine: z.string().max(120).default(''),
      scheduledAt: z.number().int().positive().nullable().optional(),
      staggerMinutes: z.number().int().min(0).max(1440).default(0),
      assetIds: assets.optional(),
      manuallyEdited: z.boolean().default(true)
    }),
    (c, input) => {
      const now = Date.now()
      transaction(c.db, () => {
        const camp = loadCampaign(c.db, input.brand, input.campaignId)
        const { rules } = accountFor(c.db, input.brand, input.accountId)
        const existing = camp.variants.find((v) => v.accountId === input.accountId)
        if (input.expected) requireThat(existing?.fingerprint === input.expected, 'stale')
        requireThat(!existing?.locked, 'delivery-locked')
        const media = assetRefs(
          c.db,
          input.brand,
          input.assetIds ?? existing?.assetIds ?? camp.assetIds
        ).map((a) => a.id)
        const sched =
          input.scheduledAt === undefined ? (existing?.scheduledAt ?? null) : input.scheduledAt
        c.db
          .prepare(
            `INSERT INTO campaign_variants
            (id, brand, campaign_id, account_id, source_revision_at_edit, title, body, mode, engine, scheduled_at, stagger_minutes, asset_ids_json, manually_edited, last_delivery_id, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'',?)
            ON CONFLICT(brand, campaign_id, account_id) DO UPDATE SET
              source_revision_at_edit=excluded.source_revision_at_edit, title=excluded.title,
              body=excluded.body, mode=excluded.mode, engine=excluded.engine,
              scheduled_at=excluded.scheduled_at, stagger_minutes=excluded.stagger_minutes,
              asset_ids_json=excluded.asset_ids_json, manually_edited=excluded.manually_edited,
              updated_at=excluded.updated_at`
          )
          .run(
            existing?.id ?? randomUUID(),
            input.brand,
            input.campaignId,
            input.accountId,
            camp.sourceRevision,
            rules.title ? input.title : '',
            input.body,
            input.mode === 'draft' && rules.draft ? 'draft' : 'publish',
            input.engine,
            sched,
            input.staggerMinutes,
            JSON.stringify(media),
            Number(input.manuallyEdited),
            now
          )
        c.db
          .prepare('UPDATE campaigns SET updated_at=? WHERE brand=? AND id=?')
          .run(now, input.brand, input.campaignId)
      })
      c.changed()
      return loadCampaign(c.db, input.brand, input.campaignId)
    }
  ),

  'campaign.delete': operation(z.strictObject({ ...scope, id }), (c, { brand, id: campId }) => {
    transaction(c.db, () => {
      const camp = loadCampaign(c.db, brand, campId)
      requireThat(
        !camp.variants.some((v) => v.delivery && PENDING.includes(v.delivery.state)),
        'delivery-locked'
      )
      releaseSnapshots(c.db, brand, campId)
      c.db.prepare('DELETE FROM campaigns WHERE brand=? AND id=?').run(brand, campId)
    })
    c.changed()
    return { deleted: campId }
  }),

  // Returns a proposal for the editor. Nothing is saved or published.
  'campaign.adapt': operation(
    z.strictObject({ ...scope, campaignId: id, accountId: id, engine: engineId }),
    async (c, { brand, campaignId, accountId, engine }) => {
      const camp = loadCampaign(c.db, brand, campaignId)
      const acc = accountFor(c.db, brand, accountId)
      const existing = camp.variants.find((v) => v.accountId === accountId)
      requireThat(!existing?.locked, 'delivery-locked')
      const writer = await approveAdaptation(c, camp, [acc], engine)
      const { title, body } = await writer.write(acc)
      const mimes = assetRefs(c.db, brand, existing?.assetIds ?? []).map((a) => a.mime)
      return {
        title,
        body,
        compliance: checkVariant(readPlaybook(c.db, brand), acc.platform, acc.rules, title, body, mimes)
      }
    }
  ),

  // Saves proposals only into versions the operator has not edited.
  'campaign.adaptAll': operation(
    z.strictObject({
      ...scope,
      campaignId: id,
      accountIds: accounts.refine((list) => list.length > 0),
      engine: engineId
    }),
    async (c, { brand, campaignId, accountIds, engine }) => {
      const camp = loadCampaign(c.db, brand, campaignId)
      const chosen = accountIds.map((accountId) => {
        const v = camp.variants.find((x) => x.accountId === accountId)
        requireThat(v, 'invalid')
        requireThat(!v.locked, 'delivery-locked')
        requireThat(!v.manuallyEdited, 'stale')
        return { v, acc: accountFor(c.db, brand, accountId) }
      })
      const writer = await approveAdaptation(
        c,
        camp,
        chosen.map((x) => x.acc),
        engine
      )
      const adapted: string[] = []
      const failed: Array<{ accountId: string; error: Code }> = []
      for (const { v, acc } of chosen) {
        try {
          const copy = await writer.write(acc)
          transaction(c.db, () => {
            const now = loadCampaign(c.db, brand, campaignId).variants.find((x) => x.id === v.id)
            requireThat(
              now && !now.locked && !now.manuallyEdited && now.fingerprint === v.fingerprint,
              'stale'
            )
            c.db
              .prepare(
                'UPDATE campaign_variants SET title=?, body=?, source_revision_at_edit=?, updated_at=? WHERE brand=? AND id=?'
              )
              .run(copy.title, copy.body, camp.sourceRevision, Date.now(), brand, v.id)
          })
          adapted.push(v.accountId)
          c.changed()
        } catch (e) {
          c.signal.throwIfAborted()
          failed.push({ accountId: v.accountId, error: e instanceof Issue ? e.code : 'connection' })
        }
      }
      return { adapted, failed, campaign: loadCampaign(c.db, brand, campaignId) }
    },
    { timeoutMs: 15 * 60_000 }
  ),

  // Saves immutable revisions, used for manual export. Never creates a delivery.
  'campaign.stageBatch': operation(
    z.strictObject({
      ...scope,
      campaignId: id,
      accountIds: accounts.refine((list) => list.length > 0),
      baseScheduledAt: z.number().int().positive().nullable().default(null),
      staggerMinutes: z.number().int().min(0).max(1440).default(0)
    }),
    (c, { brand, campaignId, accountIds, baseScheduledAt, staggerMinutes }) => {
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
        const camp = loadCampaign(c.db, brand, campaignId)
        let automatedIndex = 0
        for (const accountId of accountIds) {
          const variant = camp.variants.find((v) => v.accountId === accountId)
          requireThat(variant, 'invalid')
          const { platform } = variant
          if (variant.locked) {
            blocked.push({ accountId, platform, reason: 'delivery-locked' })
            continue
          }
          if (!variant.compliance.passed) {
            const first = variant.compliance.issues.find((i) => i.severity === 'block')
            blocked.push({ accountId, platform, reason: first?.message || 'compliance' })
            continue
          }
          const scheduledAt = variant.manualOnly
            ? null
            : (variant.scheduledAt ??
              (baseScheduledAt ? baseScheduledAt + automatedIndex * staggerMinutes * 60_000 : null))
          if (!variant.manualOnly) automatedIndex += 1
          staged.push({
            accountId,
            platform,
            manualOnly: variant.manualOnly,
            ...snapshot(c.db, brand, variant),
            title: variant.title,
            body: variant.body,
            mode: variant.mode,
            engine: variant.engine,
            scheduledAt,
            assetIds: variant.assetIds
          })
        }
      })
      c.changed()
      return { staged, blocked }
    }
  ),

  'campaign.approve': operation(
    z.strictObject({
      ...scope,
      campaignId: id,
      audience: z.literal('public'),
      permitted: z.literal(true),
      targets: z
        .array(target)
        .min(1)
        .max(20)
        .refine((list) => new Set(list.map((t) => t.accountId)).size === list.length)
    }),
    async (c, { brand, campaignId, targets }) => {
      const find = (t: z.infer<typeof target>, camp = loadCampaign(c.db, brand, campaignId)) =>
        approvable(
          camp.variants.find((v) => v.accountId === t.accountId),
          t
        )
      const camp = loadCampaign(c.db, brand, campaignId)
      checkCitations(c.db, brand, campaignId)
      const prepared: Array<{ t: z.infer<typeof target>; d: PreparedDelivery }> = []
      for (const t of targets) {
        const v = find(t, camp)
        prepared.push({
          t,
          d: await prepareDelivery(c, brand, {
            account: t.accountId,
            engine: t.engine,
            instance: t.instance,
            mode: t.mode,
            due: t.due,
            title: v.title,
            body: v.body,
            attachments: v.assetIds
          })
        })
      }
      const review = prepared.map(({ d }) => reviewTarget(c, brand, d))
      requireThat(
        await c.ports.approve({
          purpose: targets.every((t) => t.mode === 'draft') ? 'draft' : 'publish',
          platform: review[0].platform,
          engine: prepared.map(({ d }) => d.e.destination).join(', '),
          engineKey: prepared.map(({ d }) => d.e.key).join(', '),
          target: review.map((r) => r.label).join(', '),
          destination: prepared.map(({ d }) => d.site.url).join('\n'),
          description: review.map((r) => `${r.label}\n${r.review!.content}`).join('\n\n'),
          summary: { source: camp.title, targets: review }
        }),
        'canceled'
      )
      c.signal.throwIfAborted()
      requireThat(c.active === brand, 'forbidden')
      const created = Date.now()
      const jobs = transaction(c.db, () => {
        checkCitations(c.db, brand, campaignId)
        const latest = loadCampaign(c.db, brand, campaignId)
        const recorded = prepared.map(({ t, d }) => {
          const v = find(t, latest)
          const { docId, revision } = snapshot(c.db, brand, v, true)
          const deliveryId = recordDelivery(c, brand, d, docId, revision, created)
          c.db
            .prepare(
              'UPDATE campaign_variants SET last_delivery_id=?, engine=?, mode=?, scheduled_at=?, updated_at=? WHERE brand=? AND id=?'
            )
            .run(deliveryId, t.engine, t.mode, t.due, created, brand, v.id)
          return { id: deliveryId, account: t.accountId, immediate: t.due === null }
        })
        c.db
          .prepare('UPDATE campaigns SET updated_at=? WHERE brand=? AND id=?')
          .run(created, brand, campaignId)
        return recorded
      })
      c.changed()
      const outcomes = await Promise.all(
        jobs.map((j) =>
          j.immediate
            ? runDelivery(c, brand, j.id, true)
            : { id: j.id, account: j.account, state: 'scheduled' }
        )
      )
      c.changed()
      return { jobs: outcomes }
    },
    { timeoutMs: 30 * 60_000 }
  )
}
