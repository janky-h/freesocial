import { z } from 'zod'
import { scope, id, type Context } from '../../main/runtime/core/operation'
import { requireThat } from '../../main/runtime/core/storage'
import { centerAddress, profileDetails } from './accountCenter'
import type { Link } from './index'
import type { Observation } from './monitor'

export const dayRange = z
  .strictObject({ ...scope, id, from: z.iso.date(), to: z.iso.date() })
  .refine(({ from, to }) => from <= to && Date.parse(to) - Date.parse(from) <= 365 * 86400000)
type Range = z.infer<typeof dayRange>

export function profileDays(c: Context, a: Range, link: Link) {
  const url = centerAddress(c, a.brand, a.id, link.platform)
  return c.db
    .prepare(
      `SELECT * FROM (
    SELECT d.day,d.offset_minutes,p.sample,p.observed_at,p.details,
      row_number() OVER (PARTITION BY d.day ORDER BY p.observed_at DESC,p.rowid DESC) AS rank
    FROM account_profiles p JOIN profile_days d ON d.sample=p.sample
    WHERE p.brand=? AND p.id=? AND p.instance=? AND p.work_id=? AND p.url=? AND p.accepted=1
      AND d.day BETWEEN ? AND ?
    ) WHERE rank=1 ORDER BY day`
    )
    .all(a.brand, a.id, link.instance, link.accountId, url, a.from, a.to)
    .map((row) => ({
      day: String(row.day),
      offsetMinutes: Number(row.offset_minutes),
      sample: String(row.sample),
      observedAt: Number(row.observed_at),
      details: profileDetails.parse(JSON.parse(String(row.details)))
    }))
}

export function watchDays(c: Context, a: Range, link: Link) {
  requireThat(c.active === a.brand, 'forbidden')
  return c.db
    .prepare(
      `SELECT * FROM (
    SELECT d.day,d.offset_minutes,s.id,s.at,s.partial,s.metrics,s.items,
      json_array_length(d.captured_comments) AS collected,
      row_number() OVER (PARTITION BY d.day ORDER BY s.partial ASC,s.at DESC,s.rowid DESC) AS rank
    FROM samples s JOIN watch_days d ON d.sample=s.id
    JOIN watches w ON w.id=s.watch
    WHERE w.brand=? AND s.watch=? AND s.instance=? AND d.work_id=? AND d.day BETWEEN ? AND ?
    ) WHERE rank=1 ORDER BY day`
    )
    .all(a.brand, a.id, link.instance, link.accountId, a.from, a.to)
    .map((row) => {
      const { _display, ...metrics } = JSON.parse(String(row.metrics))
      return {
        day: String(row.day),
        offsetMinutes: Number(row.offset_minutes),
        sample: String(row.id),
        observedAt: Number(row.at),
        partial: !!row.partial,
        metrics: metrics as Observation['metrics'],
        display: _display as Observation['display'],
        items: JSON.parse(String(row.items)) as Observation['items'],
        collectedComments: row.collected === null ? null : Number(row.collected)
      }
    })
}
