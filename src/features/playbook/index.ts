import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { operation, scope } from '../../main/runtime/core/operation'
import { requireThat, transaction } from '../../main/runtime/core/storage'
import { channelFor } from '../../shared/channels'

export type PlaybookPillar = { id: string; name: string; targetPct: number; color: string }
export type PlaybookRule = {
  id: string
  category: 'ad-law' | 'diversion' | 'disclosure' | 'custom'
  phrase: string
  replacement: string
  platforms: string[]
  severity: 'block' | 'warn'
}
export type PlaybookFact = { id: string; label: string; value: string; verifiedAt: string }
export type PlaybookFaq = {
  id: string
  title: string
  keywords: string[]
  answer: string
  usedCount: number
}

export type BrandPlaybook = {
  brand: string
  revision: number
  positioning: string
  toneTags: string[]
  languages: string[]
  pillars: PlaybookPillar[]
  rules: PlaybookRule[]
  facts: PlaybookFact[]
  faqs: PlaybookFaq[]
  updatedAt: number
}

export type ComplianceIssue = {
  ruleId: string
  category: PlaybookRule['category'] | 'limit' | 'media'
  severity: 'block' | 'warn'
  phrase: string
  replacement: string
  message: string
  limit?: number
  length?: number
}

const pillarSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  targetPct: z.number().int().min(0).max(100),
  color: z.string().min(1).max(32)
})

const ruleSchema = z.strictObject({
  id: z.string().min(1).max(64),
  category: z.enum(['ad-law', 'diversion', 'disclosure', 'custom']),
  phrase: z.string().trim().min(1).max(120),
  replacement: z.string().trim().max(120),
  platforms: z.array(z.string().min(1).max(40)).max(20),
  severity: z.enum(['block', 'warn'])
})

const factSchema = z.strictObject({
  id: z.string().min(1).max(64),
  label: z.string().trim().min(1).max(100),
  value: z.string().trim().min(1).max(500),
  verifiedAt: z.string().trim().max(40)
})

const faqSchema = z.strictObject({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(120),
  keywords: z.array(z.string().trim().min(1).max(60)).max(20),
  answer: z.string().trim().min(1).max(1000),
  usedCount: z.number().int().min(0).default(0)
})

export function defaultPlaybook(brand: string): BrandPlaybook {
  return {
    brand,
    revision: 0,
    positioning: '',
    toneTags: ['Warm & grounded', 'Evidence-first'],
    languages: ['zh-CN', 'en'],
    pillars: [
      { id: 'lab-test', name: 'Product Lab Test', targetPct: 40, color: '#4176e6' },
      { id: 'tutorial', name: 'How-To & Tutorial', targetPct: 30, color: '#15803d' },
      { id: 'bts', name: 'Behind the Scenes', targetPct: 20, color: '#6d28d9' },
      { id: 'promo', name: 'Launch & Promo', targetPct: 10, color: '#61666b' }
    ],
    rules: [
      {
        id: 'ad-1',
        category: 'ad-law',
        phrase: '最',
        replacement: '更',
        platforms: ['douyin', 'xiaohongshu', 'weixin-official'],
        severity: 'warn'
      },
      {
        id: 'ad-2',
        category: 'ad-law',
        phrase: '全网第一',
        replacement: '口碑热销',
        platforms: ['douyin', 'xiaohongshu', 'weixin-official'],
        severity: 'block'
      },
      {
        id: 'ad-3',
        category: 'ad-law',
        phrase: '国家级',
        replacement: '专业级',
        platforms: ['douyin', 'xiaohongshu', 'weixin-official'],
        severity: 'block'
      },
      {
        id: 'div-1',
        category: 'diversion',
        phrase: '加我微信',
        replacement: '评论区交流',
        platforms: ['douyin', 'xiaohongshu'],
        severity: 'block'
      }
    ],
    facts: [],
    faqs: [],
    updatedAt: 0
  }
}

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

export function readPlaybook(db: DatabaseSync, brand: string): BrandPlaybook {
  const row = db.prepare('SELECT * FROM brand_playbooks WHERE brand=?').get(brand) as
    Record<string, unknown> | undefined
  if (!row) return defaultPlaybook(brand)
  return {
    brand,
    revision: Number(row.revision),
    positioning: String(row.positioning),
    toneTags: parseJson<string[]>(row.tone_tags, []),
    languages: parseJson<string[]>(row.languages, ['zh-CN', 'en']),
    pillars: parseJson<PlaybookPillar[]>(row.pillars_json, []),
    rules: parseJson<PlaybookRule[]>(row.rules_json, []),
    facts: parseJson<PlaybookFact[]>(row.facts_json, []),
    faqs: parseJson<PlaybookFaq[]>(row.faqs_json, []),
    updatedAt: Number(row.updated_at)
  }
}

// Deterministic local compliance check — runs before any AI or DSphere call.
export function lintContent(
  playbook: BrandPlaybook,
  platform: string,
  title: string,
  body: string
): { passed: boolean; blocking: number; warnings: number; issues: ComplianceIssue[] } {
  const issues: ComplianceIssue[] = []
  const combined = `${title}\n${body}`
  const lower = combined.toLowerCase()

  for (const rule of playbook.rules) {
    if (rule.platforms.length > 0 && !rule.platforms.includes(platform)) continue
    const needle = rule.phrase.trim()
    if (!needle) continue
    if (lower.includes(needle.toLowerCase())) {
      issues.push({
        ruleId: rule.id,
        category: rule.category,
        severity: rule.severity,
        phrase: needle,
        replacement: rule.replacement,
        message: rule.replacement
          ? `Matched "${needle}" (${rule.category}) — replace with "${rule.replacement}"`
          : `Matched restricted phrase "${needle}" (${rule.category})`
      })
    }
  }

  const ch = channelFor(platform)
  if (ch) {
    if (ch.title > 0 && title.trim().length === 0) {
      issues.push({
        ruleId: 'channel-title-required',
        category: 'limit',
        severity: 'block',
        phrase: '',
        replacement: '',
        message: `Title is required for ${platform} (max ${ch.title} chars)`,
        limit: ch.title
      })
    }
    const titleLength = Array.from(title).length
    const bodyLength = Array.from(body).length
    if (ch.title > 0 && titleLength > ch.title) {
      issues.push({
        ruleId: 'channel-title-limit',
        category: 'limit',
        severity: 'block',
        phrase: '',
        replacement: '',
        message: `Title exceeds ${ch.title} characters (${titleLength}/${ch.title})`,
        limit: ch.title,
        length: titleLength
      })
    }
    if (bodyLength > ch.limit) {
      issues.push({
        ruleId: 'channel-body-limit',
        category: 'limit',
        severity: 'block',
        phrase: '',
        replacement: '',
        message: `Body exceeds ${ch.limit} characters (${bodyLength}/${ch.limit})`,
        limit: ch.limit,
        length: bodyLength
      })
    }
  }

  return summarize(issues)
}

export function summarize(issues: ComplianceIssue[]) {
  const blocking = issues.filter((i) => i.severity === 'block').length
  const warnings = issues.filter((i) => i.severity === 'warn').length
  return { passed: blocking === 0, blocking, warnings, issues }
}

// Brand rules only. Length and media limits belong to the delivery validator.
export function assertCompliant(
  db: DatabaseSync,
  brand: string,
  platform: string,
  title: string,
  body: string
) {
  const { issues } = lintContent(readPlaybook(db, brand), platform, title, body)
  requireThat(
    !issues.some((i) => i.severity === 'block' && i.category !== 'limit'),
    'compliance-blocked'
  )
}

export function matchFaqsForText(playbook: BrandPlaybook, text: string): PlaybookFaq[] {
  const lower = text.toLowerCase()
  return playbook.faqs
    .map((faq) => {
      const hits = faq.keywords.filter((k) => k.trim() && lower.includes(k.trim().toLowerCase())).length
      const titleHit = faq.title.trim() && lower.includes(faq.title.trim().toLowerCase()) ? 1 : 0
      return { faq, score: hits * 2 + titleHit }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.faq)
}

export function playbookContextSummary(playbook: BrandPlaybook): string {
  const lines: string[] = []
  if (playbook.positioning.trim()) lines.push(`Brand positioning: ${playbook.positioning.trim()}`)
  if (playbook.toneTags.length) lines.push(`Tone: ${playbook.toneTags.join(', ')}`)
  if (playbook.facts.length) {
    lines.push(
      'Verified facts:\n' +
        playbook.facts.map((f) => `- ${f.label}: ${f.value} (${f.verifiedAt || 'verified'})`).join('\n')
    )
  }
  const forbidden = playbook.rules
    .filter((r) => r.severity === 'block')
    .map((r) => r.phrase)
    .slice(0, 20)
  if (forbidden.length) lines.push(`Forbidden terms (never use): ${forbidden.join(', ')}`)
  return lines.join('\n')
}

export const playbookOps = {
  'playbook.get': operation(z.strictObject(scope), (c, { brand }) => readPlaybook(c.db, brand)),
  'playbook.save': operation(
    z.strictObject({
      ...scope,
      expectedRevision: z.number().int().min(0),
      positioning: z.string().max(2000),
      toneTags: z.array(z.string().trim().min(1).max(60)).max(20),
      languages: z.array(z.string().trim().min(1).max(20)).max(10),
      pillars: z.array(pillarSchema).max(20),
      rules: z.array(ruleSchema).max(100),
      facts: z.array(factSchema).max(60),
      faqs: z.array(faqSchema).max(60)
    }),
    (c, input) => {
      const now = Date.now()
      const next = transaction(c.db, () => {
        const row = c.db
          .prepare('SELECT revision FROM brand_playbooks WHERE brand=?')
          .get(input.brand) as { revision: number } | undefined
        const currentRev = row ? Number(row.revision) : 0
        requireThat(currentRev === input.expectedRevision, 'stale')
        const nextRev = currentRev + 1
        c.db
          .prepare(
            `INSERT INTO brand_playbooks
            (brand, revision, positioning, tone_tags, languages, pillars_json, rules_json, facts_json, faqs_json, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(brand) DO UPDATE SET
              revision=excluded.revision,
              positioning=excluded.positioning,
              tone_tags=excluded.tone_tags,
              languages=excluded.languages,
              pillars_json=excluded.pillars_json,
              rules_json=excluded.rules_json,
              facts_json=excluded.facts_json,
              faqs_json=excluded.faqs_json,
              updated_at=excluded.updated_at`
          )
          .run(
            input.brand,
            nextRev,
            input.positioning,
            JSON.stringify(input.toneTags),
            JSON.stringify(input.languages),
            JSON.stringify(input.pillars),
            JSON.stringify(input.rules),
            JSON.stringify(input.facts),
            JSON.stringify(input.faqs),
            now
          )
        return readPlaybook(c.db, input.brand)
      })
      c.changed()
      return next
    }
  ),
  'playbook.lint': operation(
    z.strictObject({
      ...scope,
      platform: z.string().min(1).max(40),
      title: z.string().max(400),
      body: z.string().max(30000)
    }),
    (c, { brand, platform, title, body }) =>
      lintContent(readPlaybook(c.db, brand), platform, title, body)
  ),
  'playbook.matchFaq': operation(
    z.strictObject({
      ...scope,
      text: z.string().max(4000)
    }),
    (c, { brand, text }) => matchFaqsForText(readPlaybook(c.db, brand), text)
  )
}
