import type { DatabaseSync } from 'node:sqlite'
import { hour, sampleReader, windows } from '../social/checkpoints'

export function count(raw: string | null, key: string) {
  try {
    const value = JSON.parse(raw || '{}')[key]
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
  } catch {
    return null
  }
}
type Latest = {
  id: string
  platform: string
  account_label: string
  observed_at: number | null
  metrics: string | null
  url: string
}
type Receipt = {
  delivery: string
  watch: string
  account: string
  accountLabel: string
  binding: string
  platform: string
  url: string
  verifiedAt: number
  doc: string
  revision: number
  campaign: string | null
  title: string | null
  pillar: string | null
  format: string | null
}
export function checkpointOverview(
  db: DatabaseSync,
  brand: string,
  now: number,
  cutoff: number,
  metricSpec: Record<string, string>,
  latest: Latest[],
  binding: (id: string) => string | null | undefined
) {
  const receipts = db
    .prepare(
      `SELECT r.delivery,r.watch,d.account,a.label AS accountLabel,r.binding,a.platform,w.url,r.verified_at AS verifiedAt,
 d.doc,d.revision,x.campaign,x.title,x.pillar,x.format
 FROM post_receipts r JOIN deliveries d ON d.id=r.delivery AND d.binding=r.binding
 JOIN watches w ON w.id=r.watch AND w.account=d.account AND w.brand=d.brand AND w.url=d.reference AND w.kind='post'
 JOIN accounts a ON a.id=d.account AND a.brand=d.brand
 LEFT JOIN approval_attribution x ON x.delivery=d.id
 WHERE d.brand=? AND d.mode='publish' AND d.state='verified' AND d.evidence<>'' AND r.verified_at<=?
 ORDER BY r.verified_at DESC,r.delivery`
    )
    .all(brand, now) as Receipt[]
  const read = sampleReader(db)
  const trajectories = receipts
    .filter((r) => binding(r.account) === r.binding)
    .map((row) => {
      const metricKey = metricSpec[row.platform] ?? 'likes'
      const points = windows.map(({ hours, grace, label }) => {
        const start = row.verifiedAt + hours * hour,
          end = start + grace * hour
        const sample = now >= start ? read(row.delivery, start, end, now) : undefined
        const postValue = sample ? count(sample.metrics, metricKey) : null
        return {
          checkpoint: label,
          postValue,
          at: sample?.at ?? null,
          sample: sample?.id ?? null,
          status: sample
            ? postValue === null
              ? 'hidden'
              : 'measured'
            : now < start
              ? 'upcoming'
              : now >= end
                ? 'missed'
                : 'open'
        }
      })
      return { ...row, metricKey, points }
    })
  const results = trajectories
    .filter((r) => r.verifiedAt >= cutoff)
    .map((row) => {
      const peers = trajectories.filter(
        (p) =>
          row.format &&
          p.verifiedAt < row.verifiedAt &&
          p.account === row.account &&
          p.binding === row.binding &&
          p.platform === row.platform &&
          p.format === row.format
      )
      const points = row.points.map((pt, i) => {
        const values = peers
          .map((p) => p.points[i].postValue)
          .filter((x): x is number => x !== null)
          .slice(0, 20)
          .sort((a, b) => a - b)
        const n = values.length
        return {
          ...pt,
          peerCount: n,
          medianValue: n < 5 ? null : (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2
        }
      })
      const { binding: _, ...visible } = row
      return { ...visible, points }
    })
  const first = results[0]
  const legacy = latest
    .filter((r) => r.observed_at !== null)
    .sort((a, b) => b.observed_at! - a.observed_at!)[0]
  const featuredWatch = first
    ? {
        url: first.url,
        platform: first.platform,
        accountLabel: first.accountLabel,
        metricKey: first.metricKey,
        verifiedAt: first.verifiedAt,
        at: null,
        value: null
      }
    : legacy
      ? {
          url: legacy.url,
          platform: legacy.platform,
          accountLabel: legacy.account_label,
          metricKey: metricSpec[legacy.platform] ?? 'likes',
          verifiedAt: null,
          at: legacy.observed_at,
          value: count(legacy.metrics, metricSpec[legacy.platform] ?? 'likes')
        }
      : null
  const velocity =
    first?.points ??
    windows.map(({ label }) => ({
      checkpoint: label,
      postValue: null,
      at: null,
      sample: null,
      status: 'unknown',
      peerCount: 0,
      medianValue: null
    }))
  return { results, featuredWatch, velocity }
}
