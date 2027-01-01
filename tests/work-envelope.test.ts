import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseWorkReply,
  parseInstances,
  isRetryableWorkReadError
} from '../src/features/setup/connector'
import { fixture } from './support'

test('parseWorkReply unwraps the nested AccountOperationResult envelope from dsagent_read/dsagent_invoke', () => {
  const listEnvelope = {
    ok: true,
    data: {
      operationId: 'gw-op-1',
      status: 'succeeded',
      data: {
        status: 'available',
        stage: 'listed',
        warnings: [],
        data: {
          page: 1,
          pageSize: 50,
          total: 2,
          records: [
            {
              accountId: 'acc-1',
              appId: 'app-1',
              appName: 'Douyin',
              accountName: 'Demo',
              enabled: true,
              allowedActions: ['get', 'open']
            }
          ]
        }
      }
    }
  }
  const list = parseWorkReply('list', listEnvelope) as { total: number; records: unknown[] }
  assert.equal(list.total, 2)
  assert.equal(list.records.length, 1)

  const getEnvelope = {
    ok: true,
    data: {
      operationId: 'gw-op-2',
      status: 'succeeded',
      data: {
        status: 'available',
        stage: 'read',
        warnings: [],
        data: {
          account: {
            accountId: 'acc-1',
            appId: 'app-1',
            appName: 'Douyin',
            accountName: 'Demo',
            enabled: true,
            allowedActions: ['get', 'update']
          },
          remark: 'Notes'
        }
      }
    }
  }
  const detail = parseWorkReply('get', getEnvelope) as { remark: string }
  assert.equal(detail.remark, 'Notes')

  const createEnvelope = {
    ok: true,
    data: {
      operationId: 'gw-op-3',
      status: 'succeeded',
      data: {
        status: 'waiting-user',
        operationId: 'acct-op-9',
        accountId: 'acc-9',
        stage: 'review',
        warnings: []
      }
    }
  }
  const created = parseWorkReply('create', createEnvelope) as {
    status: string
    operationId?: string
    accountId?: string
  }
  assert.equal(created.status, 'waiting-user')
  assert.equal(created.operationId, 'acct-op-9')
  assert.equal(created.accountId, 'acc-9')

  assert.throws(
    () =>
      parseWorkReply('list', {
        ok: true,
        data: {
          operationId: 'gw-op-4',
          status: 'succeeded',
          data: { status: 'failed', stage: 'listed', warnings: [], data: {} }
        }
      }),
    /connection/
  )
})

test('parseInstances reads browser.displayName from dsagent_list_instances', () => {
  const res = parseInstances({
    ok: true,
    data: [
      {
        instanceId: 'browser_abc',
        browser: { displayName: 'dsphere · Default', product: 'dsphere' }
      }
    ]
  })
  assert.equal(res.status, 'online')
  assert.deepEqual(res.instances, [{ id: 'browser_abc', name: 'dsphere · Default' }])
})

test('isRetryableWorkReadError identifies transient pre-dispatch TARGET_BUSY errors only', () => {
  assert.equal(
    isRetryableWorkReadError({
      ok: false,
      error: {
        code: 'TARGET_BUSY',
        businessCode: 'WORK_UNANSWERED',
        retryable: true,
        dispatchStatus: 'not-dispatched'
      }
    }),
    true
  )
  assert.equal(
    isRetryableWorkReadError({
      ok: false,
      error: { code: 'OUTCOME_UNKNOWN', retryable: true, dispatchStatus: 'dispatched' }
    }),
    false
  )
  assert.equal(
    isRetryableWorkReadError({
      ok: false,
      error: { code: 'POLICY_DENIED', retryable: false, dispatchStatus: 'not-dispatched' }
    }),
    false
  )
})

test('work.list with socialOnly scans pages and returns only recognized social platforms', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'SocialScan' })).active
  const page1 = Array.from({ length: 50 }, (_, i) => ({
    accountId: `shop-${i}`,
    appId: 'shop-app',
    appName: 'TikTok Shop·全球',
    accountName: `Shop ${i}`,
    enabled: true,
    allowedActions: ['get']
  }))
  const page2 = [
    {
      accountId: 'xhs-1',
      appId: 'xhs-app',
      appName: '小红书',
      accountName: 'Creator XHS',
      enabled: true,
      allowedActions: ['get', 'update']
    },
    {
      accountId: 'dy-1',
      appId: 'dy-app',
      appName: '抖音',
      accountName: 'Creator DY',
      enabled: true,
      allowedActions: ['get']
    }
  ]
  f.ports.work = async (_, __, op, args) => {
    assert.equal(op, 'list')
    const p = Number(args.page)
    return { records: p === 1 ? page1 : page2, total: 52 }
  }
  const res = await f.call('work.list', { brand, instance: 'inst-1', page: 1, socialOnly: true })
  assert.equal(res.totalAll, 52)
  assert.equal(res.total, 2)
  assert.deepEqual(
    res.records.map((r) => r.accountId),
    ['xhs-1', 'dy-1']
  )
})

test('work.importBatch imports multiple selected Work accounts and isolates duplicates/failures', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'BatchWork' })).active
  const remotes = new Map([
    [
      'xhs-1',
      {
        accountId: 'xhs-1',
        appId: 'app-xhs',
        appName: '小红书',
        accountName: 'Brand XHS',
        enabled: true,
        allowedActions: ['get', 'open']
      }
    ],
    [
      'dy-1',
      {
        accountId: 'dy-1',
        appId: 'app-dy',
        appName: '抖音',
        accountName: 'Brand DY',
        enabled: true,
        allowedActions: ['get', 'open']
      }
    ]
  ])
  f.ports.work = async (_, __, op, args) => {
    assert.equal(op, 'get')
    const rec = remotes.get(String(args.accountId))
    assert(rec)
    return { account: rec, remark: 'synced' }
  }
  const res = await f.call('work.importBatch', {
    brand,
    instance: 'inst-1',
    items: [
      { appId: 'app-xhs', accountId: 'xhs-1', accountName: 'Brand XHS', handle: 'brand-xhs' },
      { appId: 'app-dy', accountId: 'dy-1', accountName: 'Brand DY', handle: 'brand-dy' }
    ]
  })
  assert.equal(res.imported, 2)
  assert.equal(res.duplicates, 0)
  assert.equal(res.failed, 0)
  const snap = await f.call('workspace.list', {})
  assert.equal(snap.accounts.length, 2)
  assert(snap.accounts.every((a) => a.workId && a.instance === 'inst-1'))

  // Re-importing reports duplicates without failing the batch
  const again = await f.call('work.importBatch', {
    brand,
    instance: 'inst-1',
    items: [{ appId: 'app-xhs', accountId: 'xhs-1', accountName: 'Brand XHS', handle: 'brand-xhs' }]
  })
  assert.equal(again.imported, 0)
  assert.equal(again.duplicates, 1)
})
