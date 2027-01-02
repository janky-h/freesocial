import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  growthChange,
  growthDays,
  growthSeries,
  type ProfileDays
} from '../src/renderer/src/accountGrowthSeries'

test('growth periods end today and follow local calendar days across leap years and DST', () => {
  for (const period of [7, 30, 90] as const) {
    const days = growthDays(new Date(2024, 2, 11, 0, 5), period)
    assert.equal(days.at(-1), '2024-03-11')
    assert.equal(days.at(-2), '2024-03-10')
    assert.equal(new Set(days).size, period)
    if (period > 7) assert.equal(days.at(-12), '2024-02-29')
  }
  assert.equal(growthDays(new Date(2027, 0, 2), 7)[0], '2026-12-27')
})

test('growth plots only sampled days, keeps zero and units, and compares like counters', () => {
  const days = growthDays(new Date(2027, 0, 7), 7)
  const rows: ProfileDays = [0, 1, 3, 4].map((i, n) => ({
    day: days[i],
    observedAt: Date.parse(days[i]),
    offsetMinutes: 0,
    sample: String(i),
    details: {
      name: 'Studio',
      publicId: 'studio',
      followers: ['1.2万', '12,003', '13K', '14K+'][n],
      following: '0',
      likes: null,
      posts: ['10', null, '9', '8'][n]
    }
  }))
  const followers = growthSeries(days, rows, 'followers')
  assert.deepEqual(
    followers.segments.map((group) => group.map((p) => p.index)),
    [
      [0, 1],
      [3, 4]
    ]
  )
  assert.deepEqual(followers.scale, { high: '14K+', low: '1.2万' })
  assert.equal(followers.points[3]?.x, 50)
  assert.equal(followers.points[0]?.raw, '1.2万')
  assert.equal(followers.points[0]?.value, 12000)
  assert.deepEqual(growthChange(followers, 3), { start: 0, value: 1000, approximate: true })
  assert.equal(growthChange(followers, 4), null)
  assert.equal(growthChange(followers, 6), null)
  const following = growthSeries(days, rows, 'following')
  assert.equal(following.points[1]?.y, 50)
  assert.equal(growthChange(following, 1)?.value, 0)
  assert.deepEqual(growthSeries(days, rows, 'likes').segments, [])
  const posts = growthSeries(days, rows, 'posts')
  assert.equal(posts.points[1], null)
  assert.deepEqual(growthChange(posts, 4), { start: 0, value: -2, approximate: false })
  assert.equal(growthChange(posts, 0), null)
})
