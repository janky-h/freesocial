import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { startDiagnostics } from '../src/main/diagnostics'
import { setTraceSink, traceDeliveryStep, traceEvent, traceSpan } from '../src/main/runtime/core/trace'
import { fixture } from './support'

test('development traces correlate nested work without serializing private input or errors', async (t) => {
  const f = fixture(t)
  const lines: string[] = []
  setTraceSink((line) => lines.push(line))
  t.after(() => setTraceSink())
  const secret = 'private-sentinel'
  const brand = (await f.call('workspace.create', { name: secret })).active
  await f.app.dispatchForBrand(brand, 'workspace.list', {})
  await f.app.dispatch({ v: 1, op: secret, data: { key: secret } })
  await f.app.dispatch({ v: 1, op: 'workspace.list', data: { prompt: secret } })
  const jobs = [1, 2].map((index) =>
    traceSpan('ipc.watch.refresh', () =>
      f.app.queue.enqueue(
        { id: secret + index, brand, account: secret, instance: secret, kind: 'watch' },
        new AbortController().signal,
        async () => {
          traceDeliveryStep(secret, 'running')
          traceDeliveryStep('open', 'running')
          return traceSpan('dsphere.page.observe', async () => {
            await Promise.resolve()
            if (index === 2) throw new Error(secret)
            return secret
          })
        }
      )
    )
  )
  const results = await Promise.allSettled(jobs)
  assert.deepEqual(results[0], { status: 'fulfilled', value: secret })
  assert.equal(results[1].status, 'rejected')
  const raw = lines.join('\n')
  assert(!raw.includes(secret) && !raw.includes(brand))
  const rows = lines.map((line) => JSON.parse(line))
  assert(rows.some((r) => r.event === 'ipc.rejected' && r.error === 'forbidden'))
  assert(rows.some((r) => r.event === 'ipc.workspace.list' && r.error === 'invalid'))
  assert(rows.some((r) => r.event === 'scheduler.workspace.list' && r.phase === 'end'))
  const roots = rows.filter((r) => r.event === 'ipc.watch.refresh' && r.phase === 'start')
  assert.equal(new Set(roots.map((r) => r.traceId)).size, 2)
  for (const root of roots) {
    const children = rows.filter((r) => r.traceId === root.traceId)
    const queued = children.find((r) => r.event === 'queue.watch' && r.phase === 'start')
    assert.equal(queued.parentId, root.spanId)
    assert(children.some((r) => r.event === 'delivery.open.running' && r.spanId === queued.spanId))
    assert(
      children.some(
        (r) => r.event === 'dsphere.page.observe' && r.parentId === queued.spanId && r.durationMs >= 0
      )
    )
  }
})

test('disabled and packaged sessions leave no log, and development logs rotate and flush', (t) => {
  const { dir } = fixture(t)
  const logs = join(dir, 'logs')
  for (const packaged of [false, true]) {
    const stop = startDiagnostics(dir, packaged, 'build', packaged ? '1' : '0')
    traceEvent('renderer.ready')
    stop()
  }
  assert(!existsSync(logs))
  mkdirSync(logs)
  const path = join(logs, 'development.log')
  writeFileSync(path, Buffer.alloc(2 * 1024 * 1024))
  const stop = startDiagnostics(dir, false, 'build', '1')
  traceEvent('renderer.ready')
  stop()
  assert.equal(statSync(join(logs, 'development.previous.log')).size, 2 * 1024 * 1024)
  const rows = readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.deepEqual(
    rows.map((r) => r.event),
    ['app.start', 'renderer.ready']
  )
})

test('a failing sink cannot change dispatch replies or run an operation twice', async (t) => {
  const f = fixture(t)
  setTraceSink(() => {
    throw new Error('disk full')
  })
  t.after(() => setTraceSink())
  await f.call('workspace.create', { name: 'Demo' })
  assert.equal((await f.call('workspace.list', {})).brands.length, 1)
  assert.deepEqual(await f.app.dispatch({}), { ok: false, error: 'invalid' })
})
