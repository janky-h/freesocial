import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { fixture } from './support'
import { createClientPool, parseWorkReply } from '../src/features/setup/connector'

test('connector reuses one MCP caller session across work.open and operations.get, recovers on drop, and isolates caller aborts', async () => {
  // Simulate DSphere's caller-scoped operation table: each MCP stdio connection gets a new callerId.
  let nextCaller = 0
  let closeCallbacks: Array<() => void> = []
  let closedCount = 0
  const operations = new Map<string, { callerId: number; status: string; pageContextId: string }>()

  type FakeClient = {
    callerId: number
    open: (accountId: string) => { operationId: string; status: string }
    getOp: (operationId: string) => { status: string; operationId?: string; pageContextId?: string }
    close: () => Promise<void>
  }

  const pool = createClientPool<FakeClient>(async () => {
    const callerId = ++nextCaller
    const listeners: Array<() => void> = []
    closeCallbacks = listeners
    const client: FakeClient = {
      callerId,
      open(accountId) {
        const operationId = `op-${accountId}-${callerId}`
        operations.set(operationId, { callerId, status: 'succeeded', pageContextId: 'ctx-1' })
        return { operationId, status: 'running' }
      },
      getOp(operationId) {
        const rec = operations.get(operationId)
        if (!rec || rec.callerId !== callerId) {
          return { status: 'record-unavailable' }
        }
        return { status: rec.status, operationId, pageContextId: rec.pageContextId }
      },
      async close() {
        closedCount++
        for (const fn of listeners) fn()
      }
    }
    return {
      client,
      onClose: (fn) => listeners.push(fn)
    }
  })

  // 1. Sequential work.open followed by work.operations.get MUST share the same caller session
  const opened = await pool.use(new AbortController().signal, async (c) => c.open('acc-sample'))
  const polled = await pool.use(new AbortController().signal, async (c) => c.getOp(opened.operationId))
  assert.equal(nextCaller, 1, 'should connect only once across open and operations.get')
  assert.equal(polled.status, 'succeeded')
  assert.equal(polled.operationId, opened.operationId)
  assert.equal(polled.pageContextId, 'ctx-1')

  // 2. Caller abort during a slow operation must NOT close the shared session for other callers
  const aborting = new AbortController()
  await assert.rejects(
    pool.use(aborting.signal, async () => {
      aborting.abort(new Error('caller-canceled'))
      throw aborting.signal.reason
    }),
    /caller-canceled/
  )
  const afterAbort = await pool.use(new AbortController().signal, async (c) =>
    c.getOp(opened.operationId)
  )
  assert.equal(nextCaller, 1, 'caller abort must not tear down shared MCP caller session')
  assert.equal(afterAbort.status, 'succeeded')

  // 3. Transport disconnect clears the pool and transparently reconnects on the next call
  for (const fn of closeCallbacks) fn()
  const afterDrop = await pool.use(new AbortController().signal, async (c) => c.callerId)
  assert.equal(afterDrop, 2, 'next call after transport drop should establish a fresh connection')

  await pool.close()
  assert.equal(closedCount, 1)
})

test('managed open handles record-unavailable safely without false connection errors after confirmed open', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'ManagedOpen' })).active
  const instance = 'dsphere-1'
  const remote = {
    accountId: 'acc-wx-1',
    accountName: '示例工作室',
    appId: 'wx-app',
    appName: '微信公众号',
    enabled: true,
    allowedActions: ['get', 'open']
  }
  f.ports.detect = async () => ({ status: 'online', instances: [{ id: instance, name: 'DSphere' }] })
  f.ports.work = async () => ({ account: remote })
  const id = await f.call('work.import', {
    brand,
    instance,
    accountName: remote.accountName,
    accountId: remote.accountId,
    appId: remote.appId,
    handle: 'sample_studio'
  })

  // Case A: Tab already opened (status: succeeded + pageContextId) with autofill running,
  // then operations.get returns record-unavailable (no operationId). Must NOT throw 'connection'.
  f.ports.work = async (_, __, op) => {
    if (op === 'get') return { account: remote }
    if (op === 'open') {
      return parseWorkReply('open', {
        ok: true,
        data: {
          status: 'succeeded',
          data: {
            status: 'succeeded',
            operationId: 'op-wx-1',
            accountId: remote.accountId,
            pageContextId: 'page-wx-1',
            autofill: { status: 'running' }
          }
        }
      })
    }
    assert.equal(op, 'operations.get')
    return parseWorkReply('operations.get', {
      ok: true,
      data: {
        status: 'succeeded',
        data: {
          stage: 'lookup',
          status: 'record-unavailable',
          warnings: []
        }
      }
    })
  }
  f.ports.session = async (_, __, run) =>
    run(async (method) => {
      if (method === 'browser.sessions.list') return { sessions: [] }
      return { pageContextId: 'page-wx-1', revision: 'r1', url: 'https://mp.weixin.qq.com/' }
    })

  const confirmedRes = await f.call('account.open', {
    brand,
    id,
    instance,
    workId: remote.accountId,
    requestId: randomUUID()
  })
  assert.equal(confirmedRes, 'signing-in')

  // Case B: Open was only 'running' (no pageContextId yet) and operations.get returns record-unavailable.
  // Must return 'unconfirmed' (never claim success, never replay, never falsely throw connection).
  let opens = 0
  f.ports.work = async (_, __, op) => {
    if (op === 'get') return { account: remote }
    if (op === 'open') {
      opens++
      return { status: 'running', operationId: 'op-wx-2' }
    }
    return { status: 'record-unavailable' }
  }
  const unconfirmedRes = await f.call('account.open', {
    brand,
    id,
    instance,
    workId: remote.accountId,
    requestId: randomUUID()
  })
  assert.equal(unconfirmedRes, 'unconfirmed')
  assert.equal(opens, 1)

  // Case C: Mismatched operationId on a non-record-unavailable reply must STILL fail with connection.
  f.ports.work = async (_, __, op) => {
    if (op === 'get') return { account: remote }
    if (op === 'open') return { status: 'running', operationId: 'op-wx-3' }
    return {
      status: 'succeeded',
      operationId: 'op-DIFFERENT',
      accountId: remote.accountId,
      pageContextId: 'p3'
    }
  }
  await assert.rejects(
    f.call('account.open', {
      brand,
      id,
      instance,
      workId: remote.accountId,
      requestId: randomUUID()
    }),
    /connection/
  )
})
