import { test } from 'node:test'
import assert from 'node:assert/strict'
import { browserResult, browserPaths } from '../src/features/setup/browser'

test('browser detection distinguishes missing, disconnected and unverified installations', () => {
  const empty = { instances: [], status: 'missing' }
  assert.equal(browserResult(empty, 'detected').status, 'offline')
  assert.equal(browserResult(empty, 'unknown').status, 'unavailable')
  assert.equal(browserResult(empty, 'not-detected').status, 'browser-not-installed')
  assert.equal(
    browserResult({ ...empty, status: 'browser-not-running' }, 'not-detected').installation,
    'detected'
  )
  const online = browserResult(
    { status: 'online', instances: [{ name: 'Browser', id: '1' }] },
    'not-detected'
  )
  assert.equal(online.status, 'online')
  assert.equal(online.installation, 'detected')
})
test('discovery checks system and per-user executable paths', () => {
  assert(
    browserPaths('darwin', '/Users/test', {}).some((p) =>
      p.replaceAll('\\', '/').endsWith('/Applications/dsphere.app/Contents/MacOS/dsphere')
    )
  )
  const paths = browserPaths('win32', 'C:\\Users\\test', { ProgramFiles: 'C:\\Program Files' })
  assert(paths.includes('C:\\Users\\test\\AppData\\Local\\DSphere\\Application\\dsphere.exe'))
  assert(paths.includes('C:\\Program Files\\DSphere\\dsphere.exe'))
})
