import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pageOpenFailure, withPostOpenRecovery } from '../src/features/social/postOpen'
import type { Invoke } from '../src/features/social/ports'

const args = {
  url: 'https://mp.weixin.qq.com/s/example',
  accountId: 'account',
  taskDescription: 'Read article',
  taskKind: 'collection'
}
const page = {
  pageContextId: 'p1',
  accountId: 'account',
  accountSite: 'own',
  url: args.url,
  revision: 'r1'
}
const interrupted = {
  ok: false,
  error: { code: 'OUTCOME_UNKNOWN', retryable: false, dispatchStatus: 'unknown' }
}

test('an interrupted open only resumes from the exact live sync task and verified page', async () => {
  for (const variant of ['same', 'different task', 'wrong account', 'ended', 'no task', 'wrong page']) {
    const calls: string[] = []
    let description: unknown
    const run: Invoke = async (method, input) => {
      calls.push(method)
      if (method === 'page.open') {
        description = input.taskDescription
        throw pageOpenFailure(interrupted)
      }
      if (method === 'agent.work.state')
        return variant === 'no task'
          ? { state: 'no-task' }
          : {
              state: variant === 'ended' ? 'ended' : 'running',
              task: {
                status: 'running',
                description: variant === 'different task' ? 'other' : description
              },
              pages: [{ pageContextId: 'p1', attention: [] }]
            }
      if (method === 'page.observe')
        return {
          ...page,
          ...(variant === 'wrong account'
            ? { accountId: 'another' }
            : variant === 'wrong page'
              ? { url: 'https://mp.weixin.qq.com/s/other' }
              : {})
        }
      assert.fail(method)
    }
    const invoke = withPostOpenRecovery(
      run,
      async () => {},
      () => {}
    )
    if (variant === 'same') assert.deepEqual(await invoke('page.open', args), page)
    else await assert.rejects(invoke('page.open', args), /page-open-unknown/)
    assert.equal(calls.filter((m) => m === 'page.open').length, 1)
  }
})

test('only confirmed non-dispatch can retry once after reconnect, using the identical key', async () => {
  const calls: string[] = []
  const keys = new Set<string | undefined>()
  const invoke = withPostOpenRecovery(
    async (method, input, key) => {
      calls.push(method)
      keys.add(key)
      throw pageOpenFailure({
        ok: false,
        error: { code: 'EXTENSION_OFFLINE', dispatchStatus: 'not-dispatched' }
      })
    },
    async () => {
      calls.push('reconnect')
    },
    () => {}
  )
  await assert.rejects(invoke('page.open', args), /browser-disconnected/)
  assert.deepEqual(calls, ['page.open', 'reconnect', 'page.open'])
  assert.equal(keys.size, 1)
  assert.ok(!keys.has(undefined))
})

test('a canceled reconnect never reopens a tab or probes another session', async () => {
  let calls = 0
  const invoke = withPostOpenRecovery(
    async () => {
      calls++
      throw pageOpenFailure(interrupted)
    },
    async () => {
      throw new Error('canceled')
    },
    () => {}
  )
  await assert.rejects(invoke('page.open', args), /canceled/)
  assert.equal(calls, 1)
  assert.equal(
    pageOpenFailure({ ok: false, error: { code: 'EXTENSION_OFFLINE' } }).code,
    'page-open-unknown'
  )
  assert.equal(pageOpenFailure({ ok: false, error: { code: 'POLICY_DENIED' } }).code, 'denied')
})
