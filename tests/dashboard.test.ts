import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildAccountCards,
  buildAudienceSeries,
  buildInsights,
  buildReleaseGroups,
  extractEngagementMetric,
  extractReachMetric,
  type ContentSessionSummary,
  type DeliveryJob,
  type WatchItem
} from '../src/renderer/src/dashboardMetrics'
import type { Account } from '../src/shared/types'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2027, 0, 1, 23, 30, 0)

function makeAccount(overrides: Partial<Account> & Pick<Account, 'id' | 'platform' | 'label'>): Account {
  return {
    handle: overrides.label,
    ...overrides
  }
}

test('dashboard metrics distinguish missing values from zero and compute release & stacked SQLite series', () => {
  // Missing vs zero contract
  assert.equal(extractReachMetric(undefined), null)
  assert.equal(extractReachMetric({}), null)
  assert.deepEqual(extractReachMetric({ views: 0 }), { key: 'views', value: 0 })
  assert.equal(extractEngagementMetric({ views: 100 }), null)
  assert.equal(extractEngagementMetric({ likes: 0, comments: 0 }), 0)

  const accounts: Account[] = [
    makeAccount({
      id: 'acc-xhs',
      platform: 'xiaohongshu',
      label: 'Brand XHS',
      instance: 'inst-1',
      sessionStatus: 'signed-in'
    }),
    makeAccount({
      id: 'acc-dy',
      platform: 'douyin',
      label: 'Brand Douyin',
      instance: 'inst-1',
      sessionStatus: 'signed-in'
    }),
    makeAccount({
      id: 'acc-ig',
      platform: 'instagram',
      label: 'Brand IG',
      sessionStatus: 'unchecked'
    })
  ]

  const jobs: DeliveryJob[] = [
    {
      id: 'job-2-xhs',
      brand: 'b1',
      account: 'acc-xhs',
      engine: 'codex',
      identity: 'id-1',
      binding: 'bind-1',
      doc: 'doc-2',
      revision: 1,
      state: 'verified',
      instance: 'inst-1',
      due: NOW - 4 * 3600 * 1000,
      reference: 'https://www.xiaohongshu.com/explore/post2',
      evidence: null,
      error: null,
      created: NOW - 5 * 3600 * 1000,
      attempt: NOW - 4 * 3600 * 1000,
      batch_id: 'batch-2',
      mode: 'publish',
      progress: [],
      docTitle: '10 Bot Newsroom',
      docBody: 'From 2 hours down to 20 minutes across channels.',
      attachmentCount: 1
    },
    {
      id: 'job-2-dy',
      brand: 'b1',
      account: 'acc-dy',
      engine: 'codex',
      identity: 'id-1',
      binding: 'bind-1',
      doc: 'doc-2',
      revision: 1,
      state: 'verified',
      instance: 'inst-1',
      due: NOW - 4 * 3600 * 1000,
      reference: 'https://www.douyin.com/video/post2',
      evidence: null,
      error: null,
      created: NOW - 5 * 3600 * 1000,
      attempt: NOW - 4 * 3600 * 1000,
      batch_id: 'batch-2',
      mode: 'publish',
      progress: [],
      docTitle: '10 Bot Newsroom',
      docBody: 'From 2 hours down to 20 minutes across channels.',
      attachmentCount: 1
    },
    {
      id: 'job-1-xhs',
      brand: 'b1',
      account: 'acc-xhs',
      engine: 'codex',
      identity: 'id-1',
      binding: 'bind-1',
      doc: 'doc-1',
      revision: 1,
      state: 'verified',
      instance: 'inst-1',
      due: NOW - 5 * DAY,
      reference: 'https://www.xiaohongshu.com/explore/post1',
      evidence: null,
      error: null,
      created: NOW - 5 * DAY,
      attempt: NOW - 5 * DAY,
      batch_id: 'batch-1',
      mode: 'publish',
      progress: [],
      docTitle: 'Previous Episode',
      docBody: 'Earlier release',
      attachmentCount: 0
    }
  ]

  const watches: WatchItem[] = [
    {
      id: 'w-xhs-2',
      brand: 'b1',
      account: 'acc-xhs',
      engine: 'codex',
      identity: 'id-1',
      binding: 'bind-1',
      anchor: null,
      url: 'https://www.xiaohongshu.com/explore/post2',
      kind: 'post',
      interval: 1,
      due: NOW + 3600 * 1000,
      error: null,
      threshold: null,
      workflow_id: null,
      alert_metric: 'likes',
      history: [
        {
          at: NOW - 30 * 60 * 1000,
          revision: 'r3',
          partial: false,
          metrics: { views: 1000, likes: 100, comments: 20 },
          display: {},
          items: []
        },
        {
          at: NOW - 2 * DAY,
          revision: 'r2',
          partial: false,
          metrics: { views: 700, likes: 60, comments: 10 },
          display: {},
          items: []
        },
        {
          at: NOW - 8 * DAY,
          revision: 'r1',
          partial: false,
          metrics: { views: 400, likes: 30, comments: 5 },
          display: {},
          items: []
        }
      ],
      comments: [
        {
          key: 'c1',
          author: 'Reader',
          body: 'Great breakdown!',
          posted: '2027-01-01 23:10',
          seen: 0,
          firstSeen: NOW - 20 * 60 * 1000,
          lastSeen: NOW - 20 * 60 * 1000
        }
      ]
    },
    {
      id: 'w-dy-2',
      brand: 'b1',
      account: 'acc-dy',
      engine: 'codex',
      identity: 'id-1',
      binding: 'bind-1',
      anchor: null,
      url: 'https://www.douyin.com/video/post2',
      kind: 'post',
      interval: 1,
      due: NOW + 3600 * 1000,
      error: null,
      threshold: null,
      workflow_id: null,
      alert_metric: 'likes',
      history: [
        {
          at: NOW - 30 * 60 * 1000,
          revision: 'r2',
          partial: false,
          metrics: { views: 2000, likes: 50, comments: 10 },
          display: {},
          items: []
        },
        {
          at: NOW - 2 * DAY,
          revision: 'r1',
          partial: false,
          metrics: { views: 1500, likes: 40, comments: 5 },
          display: {},
          items: []
        }
      ],
      comments: []
    },
    {
      id: 'w-xhs-1',
      brand: 'b1',
      account: 'acc-xhs',
      engine: 'codex',
      identity: 'id-1',
      binding: 'bind-1',
      anchor: null,
      url: 'https://www.xiaohongshu.com/explore/post1',
      kind: 'post',
      interval: 0,
      due: null,
      error: null,
      threshold: null,
      workflow_id: null,
      alert_metric: 'likes',
      history: [
        {
          at: NOW - 4 * DAY,
          revision: 'r1',
          partial: false,
          metrics: { views: 6000, likes: 300 },
          display: {},
          items: []
        }
      ],
      comments: []
    }
  ]

  const sessions: ContentSessionSummary[] = []
  const releases = buildReleaseGroups(jobs, watches, sessions, accounts, NOW)
  assert.equal(releases.length, 2)
  assert.equal(releases[0].title, '10 Bot Newsroom')
  assert.equal(releases[0].allPublished, true)
  assert.equal(releases[0].publishedCount, 2)
  assert.equal(releases[0].totalReach, 3000)
  assert.equal(releases[0].totalEngagement, 180)
  assert.equal(releases[0].engagementRate, 6)
  assert.equal(releases[0].previousReach, 6000)
  assert.equal(releases[0].previousRatioPct, 50)

  const audience = buildAudienceSeries(accounts, watches, jobs, NOW)
  assert.equal(audience.total, 9000) // 1000 + 6000 (xhs) + 2000 (douyin)
  assert.equal(audience.deltaToday, 800) // (1000-700) + (2000-1500)
  assert.equal(audience.delta7d, 600) // xhs-2 (1000-400) has >7d baseline
  assert.equal(audience.delta30d, null) // no >30d sample yet — must stay null, never 0
  assert.equal(audience.slices.find((s) => s.platform === 'instagram')?.value, null)
  assert.ok(audience.stackedDays.length >= 2)

  const accountCards = buildAccountCards(accounts, watches, jobs, NOW)
  assert.equal(accountCards.length, 3)
  const igCard = accountCards.find((c) => c.account.id === 'acc-ig')!
  assert.equal(igCard.primaryValue, null)
  assert.equal(igCard.sparkline.length, 0)
  const xhsCard = accountCards.find((c) => c.account.id === 'acc-xhs')!
  assert.equal(xhsCard.primaryValue, 7000)
  assert.equal(xhsCard.unreadComments, 1)

  const insights = buildInsights({
    locale: 'en',
    accounts,
    jobs,
    watches,
    activeJobs: [],
    releases,
    audience,
    accountCards,
    browserOnline: true,
    boundEngineReady: true
  })
  assert.ok(insights.some((i) => i.id === 'unread-comments'))
  assert.ok(insights.some((i) => i.id === 'top-reach'))
  assert.ok(insights.some((i) => i.id === 'engagement-rate'))
})
