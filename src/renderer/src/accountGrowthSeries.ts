import type { Output } from '../../shared/api'
import { dayKey, parseDisplayedCount } from './dashboardMetrics'

export type ProfileDays = Output<'account.profileDays'>
export type GrowthPeriod = 7 | 30 | 90
export type GrowthMetric = 'followers' | 'following' | 'likes' | 'posts'

// Advance calendar dates, including on days when the local UTC offset changes.
export function growthDays(today: Date, period: GrowthPeriod) {
  return Array.from({ length: period }, (_, i) =>
    dayKey(
      new Date(today.getFullYear(), today.getMonth(), today.getDate() + i + 1 - period, 12).getTime()
    )
  )
}

export function growthSeries(days: string[], rows: ProfileDays, key: GrowthMetric) {
  const indexed = new Map(rows.map((row) => [row.day, row.details[key]]))
  const readings = days.map((day) => {
    const raw = indexed.get(day)
    const value = parseDisplayedCount(raw)
    return raw && value !== null ? { raw, value } : null
  })
  const values = readings.flatMap((point) => (point ? [point.value] : []))
  const low = Math.min(...values)
  const high = Math.max(...values)
  const points = readings.map(
    (point, i) =>
      point && {
        ...point,
        index: i,
        x: (i / (days.length - 1)) * 100,
        y: high === low ? 50 : 94 - ((point.value - low) / (high - low)) * 88
      }
  )
  const segments: Array<NonNullable<(typeof points)[number]>[]> = []
  for (const point of points) {
    if (!point) continue
    if (!points[point.index - 1]) segments.push([])
    segments.at(-1)!.push(point)
  }
  // Use the platform's labels for the axis too, including abbreviations and lower bounds.
  const scale =
    high > low
      ? {
          high: points.find((p) => p?.value === high)!.raw,
          low: points.find((p) => p?.value === low)!.raw
        }
      : null
  return { points, segments, scale }
}

export function growthChange(series: ReturnType<typeof growthSeries>, index: number) {
  const first = series.segments[0]?.[0]
  const current = series.points[index]
  if (!first || !current || first.index >= index) return null
  // A platform lower bound cannot tell us the direction of change.
  if ([first, current].some((p) => p.raw.endsWith('+') || !Number.isSafeInteger(p.value))) return null
  return {
    start: first.index,
    value: current.value - first.value,
    approximate: [first, current].some((p) => /[.万亿KMB]/i.test(p.raw))
  }
}
