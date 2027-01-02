import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { requireThat } from '../../main/runtime/core/storage'
import {
  charCount,
  fitMedia,
  mediaProblem,
  publishRules,
  type PublishRules
} from '../../shared/publishing'
import {
  lintContent,
  readPlaybook,
  summarize,
  type BrandPlaybook,
  type ComplianceIssue
} from '../playbook'
import { drafts } from '../studio'

export const MAX_TITLE = 240
export const MAX_BODY = 30000
export const PENDING = ['scheduled', 'preparing', 'needs_user', 'uncertain']

type Compliance = ReturnType<typeof summarize>
export type VariantDelivery = {
  id: string
  state: string
  mode: 'publish' | 'draft'
  due: number
  at: number
  reference: string | null
  error: string | null
}

export type CampaignVariant = {
  id: string
  campaignId: string
  accountId: string
  platform: string
  accountLabel: string
  accountHandle: string
  manualOnly: boolean
  rules: PublishRules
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
  fingerprint: string
  delivery: VariantDelivery | null
  locked: boolean
  alreadyDrafted: boolean
  compliance: Compliance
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
  sourceCompliance: Compliance
  variants: CampaignVariant[]
}

type Row = Record<string, unknown>
type AssetRef = { id: string; mime: string }

function parseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback
  try {
    const parsed = JSON.parse(String(raw))
    if (parsed === null || parsed === undefined) return fallback
    if (Array.isArray(fallback) && !Array.isArray(parsed)) return fallback
    return parsed as T
  } catch {
    return fallback
  }
}

export function assetRefs(db: DatabaseSync, brand: string, ids: string[]): AssetRef[] {
  requireThat(new Set(ids).size === ids.length)
  const find = db.prepare('SELECT id,mime FROM assets WHERE brand=? AND id=?')
  return ids.map((assetId) => {
    const row = find.get(brand, assetId) as AssetRef | undefined
    requireThat(row, 'forbidden')
    return row
  })
}

export function accountFor(db: DatabaseSync, brand: string, accountId: string) {
  const acc = db
    .prepare('SELECT id,platform,label,handle FROM accounts WHERE brand=? AND id=?')
    .get(brand, accountId) as { id: string; platform: string; label: string; handle: string } | undefined
  requireThat(acc, 'forbidden')
  return { ...acc, rules: publishRules(acc.platform, acc.handle || acc.label) }
}

const issue = (
  ruleId: string,
  category: 'limit' | 'media',
  message: string,
  extra: Partial<ComplianceIssue> = {}
): ComplianceIssue => ({
  ruleId,
  category,
  severity: 'block',
  phrase: '',
  replacement: '',
  message,
  ...extra
})

export function checkVariant(
  playbook: BrandPlaybook,
  platform: string,
  rules: PublishRules,
  title: string,
  body: string,
  mimes: string[]
): Compliance {
  const issues = [...lintContent(playbook, platform, rules.title ? title : '', body).issues]
  const length = charCount(body)
  if (!body.trim()) issues.push(issue('channel-body-required', 'limit', 'Body is required'))
  if (length > rules.limit && !issues.some((i) => i.ruleId === 'channel-body-limit'))
    issues.push(
      issue('channel-body-limit', 'limit', `Body exceeds ${rules.limit} characters`, {
        limit: rules.limit,
        length
      })
    )
  const problem = mediaProblem(platform, rules, mimes)
  if (problem) issues.push(issue('media-' + problem, 'media', `Media requirement not met: ${problem}`))
  return summarize(issues)
}

const same = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b)

function deliveryState(
  db: DatabaseSync,
  brand: string,
  doc: string,
  copy: { title: string; body: string; assetIds: string[] }
) {
  const rows = db
    .prepare(
      `SELECT d.id,d.state,d.mode,d.due,d.attempt,d.reference,d.error,r.title,r.body,r.attachments
       FROM deliveries d JOIN revisions r ON r.brand=d.brand AND r.id=d.doc AND r.revision=d.revision
       WHERE d.brand=? AND d.doc=? ORDER BY d.created DESC,d.rowid DESC`
    )
    .all(brand, doc) as Array<{
    id: string
    state: string
    mode: string
    due: number
    attempt: number | null
    reference: string | null
    error: string | null
    title: string
    body: string
    attachments: string
  }>
  const holding = rows.find((r) => r.state === 'verified' || PENDING.includes(r.state))
  const shown = holding ?? rows[0]
  const delivery: VariantDelivery | null = shown
    ? {
        id: shown.id,
        state: shown.state,
        mode: shown.mode === 'draft' ? 'draft' : 'publish',
        due: Number(shown.due),
        at: Number(shown.attempt ?? shown.due),
        reference: shown.reference,
        error: shown.error
      }
    : null
  const alreadyDrafted = rows.some(
    (r) =>
      r.state === 'drafted' &&
      r.title === copy.title &&
      r.body === copy.body &&
      same(parseJson<string[]>(r.attachments, []), copy.assetIds)
  )
  return { delivery, locked: !!holding, alreadyDrafted }
}

export function loadCampaigns(db: DatabaseSync, brand: string, only?: string): CampaignItem[] {
  const playbook = readPlaybook(db, brand)
  const camps = db
    .prepare(
      'SELECT * FROM campaigns WHERE brand=? AND (? IS NULL OR id=?) ORDER BY updated_at DESC,rowid DESC'
    )
    .all(brand, only ?? null, only ?? null) as Row[]
  if (!camps.length) return []
  const allVariants = db
    .prepare(
      `SELECT v.*, a.platform, a.label AS account_label, a.handle AS account_handle
       FROM campaign_variants v
       JOIN accounts a ON a.brand=v.brand AND a.id=v.account_id
       WHERE v.brand=? AND (? IS NULL OR v.campaign_id=?)
       ORDER BY v.rowid ASC`
    )
    .all(brand, only ?? null, only ?? null) as Row[]
  const mimes = new Map(
    (db.prepare('SELECT id,mime FROM assets WHERE brand=?').all(brand) as AssetRef[]).map((a) => [
      a.id,
      a.mime
    ])
  )

  return camps.map((c) => {
    const campId = String(c.id)
    const sourceRevision = Number(c.source_revision)
    const title = String(c.title)
    const sourceBrief = String(c.source_brief)
    const variants: CampaignVariant[] = allVariants
      .filter((v) => v.campaign_id === campId)
      .map((v) => {
        const variantId = String(v.id)
        const platform = String(v.platform)
        const label = String(v.account_label)
        const handle = String(v.account_handle)
        const rules = publishRules(platform, handle || label)
        const copy = {
          title: String(v.title),
          body: String(v.body),
          assetIds: parseJson<string[]>(v.asset_ids_json, [])
        }
        const mode = v.mode === 'draft' ? ('draft' as const) : ('publish' as const)
        const engine = String(v.engine)
        const scheduledAt = v.scheduled_at == null ? null : Number(v.scheduled_at)
        return {
          id: variantId,
          campaignId: campId,
          accountId: String(v.account_id),
          platform,
          accountLabel: label,
          accountHandle: handle,
          manualOnly: !rules.automated,
          rules,
          sourceRevisionAtEdit: Number(v.source_revision_at_edit),
          sourceStale: Number(v.source_revision_at_edit) < sourceRevision,
          ...copy,
          mode,
          engine,
          scheduledAt,
          staggerMinutes: Number(v.stagger_minutes ?? 0),
          manuallyEdited: Boolean(v.manually_edited),
          lastDeliveryId: String(v.last_delivery_id ?? ''),
          updatedAt: Number(v.updated_at),
          fingerprint: createHash('sha256')
            .update(JSON.stringify([variantId, copy, mode, engine, scheduledAt]))
            .digest('hex'),
          ...deliveryState(db, brand, variantId, copy),
          compliance: checkVariant(
            playbook,
            platform,
            rules,
            copy.title,
            copy.body,
            copy.assetIds.map((a) => mimes.get(a) ?? '')
          )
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

export function loadCampaign(db: DatabaseSync, brand: string, id: string) {
  const camp = loadCampaigns(db, brand, id)[0]
  requireThat(camp, 'forbidden')
  return camp
}

export function insertCampaign(
  db: DatabaseSync,
  c: {
    brand: string
    title: string
    pillar?: string
    sourceBrief: string
    sourceUrl?: string
    sessionId?: string
    assetIds: string[]
  }
) {
  const id = randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT INTO campaigns
    (id, brand, title, pillar, source_brief, source_revision, source_url, session_id, asset_ids_json, created_at, updated_at)
    VALUES (?,?,?,?,?,1,?,?,?,?,?)`
  ).run(
    id,
    c.brand,
    c.title,
    c.pillar ?? '',
    c.sourceBrief,
    c.sourceUrl ?? '',
    c.sessionId ?? '',
    JSON.stringify(c.assetIds),
    now,
    now
  )
  return id
}

export function insertVariant(
  db: DatabaseSync,
  v: {
    brand: string
    campaignId: string
    accountId: string
    sourceRevision: number
    title: string
    body: string
    assets: AssetRef[]
    cover?: AssetRef
    mode?: 'publish' | 'draft'
    engine?: string
    scheduledAt?: number | null
  }
) {
  const { rules } = accountFor(db, v.brand, v.accountId)
  db.prepare(
    `INSERT INTO campaign_variants
    (id, brand, campaign_id, account_id, source_revision_at_edit, title, body, mode, engine, scheduled_at, stagger_minutes, asset_ids_json, manually_edited, last_delivery_id, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,0,?,0,'',?)`
  ).run(
    randomUUID(),
    v.brand,
    v.campaignId,
    v.accountId,
    v.sourceRevision,
    rules.title > 0 ? v.title.slice(0, MAX_TITLE) : '',
    v.body.slice(0, MAX_BODY),
    v.mode === 'draft' && rules.draft ? 'draft' : 'publish',
    rules.automated ? (v.engine ?? '') : '',
    rules.automated ? (v.scheduledAt ?? null) : null,
    JSON.stringify(fitMedia(rules, v.assets, v.cover).map((a) => a.id)),
    Date.now()
  )
}

// Returns the immutable revision for the current copy of a version. Call inside a transaction.
export function snapshot(db: DatabaseSync, brand: string, v: CampaignVariant, forDelivery = false) {
  const docId = v.id
  const latest = drafts(db, brand, docId)[0]
  const unchanged =
    latest && latest.title === v.title && latest.body === v.body && same(latest.attachments, v.assetIds)
  // The same copy may be published after it was saved as a platform draft.
  const used =
    forDelivery &&
    latest &&
    db
      .prepare(
        "SELECT 1 FROM deliveries WHERE brand=? AND doc=? AND revision=? AND state NOT IN ('blocked','cancelled')"
      )
      .get(brand, docId, latest.revision)
  if (unchanged && !used) return { docId, revision: latest.revision }
  if (!latest)
    db.prepare('INSERT INTO documents(id, brand, source, account) VALUES(?,?,NULL,?)').run(
      docId,
      brand,
      v.accountId
    )
  const revision = (latest?.revision ?? 0) + 1
  db.prepare(
    'INSERT INTO revisions(brand, id, revision, title, body, updated, attachments, reminder) VALUES(?,?,?,?,?,?,?,NULL)'
  ).run(brand, docId, revision, v.title, v.body, Date.now(), JSON.stringify(v.assetIds))
  return { docId, revision }
}

// Drops snapshots that never reached a delivery so their media can be released.
export function releaseSnapshots(db: DatabaseSync, brand: string, campaignId: string) {
  const unused = db
    .prepare(
      `SELECT v.id FROM campaign_variants v WHERE v.brand=? AND v.campaign_id=?
       AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.brand=v.brand AND d.doc=v.id)`
    )
    .all(brand, campaignId) as Array<{ id: string }>
  for (const { id } of unused) {
    db.prepare('DELETE FROM revisions WHERE brand=? AND id=?').run(brand, id)
    db.prepare('DELETE FROM documents WHERE brand=? AND id=?').run(brand, id)
  }
}
