import { test } from 'node:test'
import assert from 'node:assert/strict'
import { browserResult } from '../src/features/setup/browser'
import { parseInstances } from '../src/features/setup/connector'
import { fixture } from './support'

const reported = (status: string) =>
  browserResult(parseInstances({ ok: true, data: [], setup: { status } }), 'detected')
const held = ['browser-running-disconnected', 'browser-state-unknown']

test('an open or unclear browser keeps the state DSphere reported', () => {
  for (const status of held) {
    assert.deepEqual(reported(status), { status, installation: 'detected', instances: [] })
    assert.equal(browserResult({ status, instances: [] }, 'not-detected').status, status)
  }
  assert.equal(reported('browser-not-running').status, 'offline')
})

test('launch and account opening never start a browser that is open or unclear', async (t) => {
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Desk' })).active
  const { id } = await f.call('account.add', {
    brand,
    platform: 'douyin',
    handle: 'example',
    label: 'Local'
  })
  await f.call('account.bindBrowser', { brand, id, instance: 'bound' })
  let launches = 0
  let current = reported('browser-not-running')
  f.ports.detect = async () => current
  f.ports.launchBrowser = async () => {
    launches++
    return current
  }
  const target = { brand, id, instance: 'bound', workId: null }
  for (const status of held) {
    current = { status, installation: 'detected', instances: [] }
    assert.equal((await f.call('browser.launch', {})).status, status)
    assert.equal(await f.call('account.open', target), 'offline')
  }
  assert.equal(launches, 0)

  current = reported('browser-not-running')
  await f.call('browser.launch', {})
  assert.equal(await f.call('account.open', target), 'offline')
  assert.equal(launches, 2)
})
