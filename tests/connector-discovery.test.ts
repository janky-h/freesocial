import { test } from 'node:test'
import assert from 'node:assert/strict'
import { discoveryEnvironment } from '../src/features/setup/connector'
test('pass the user temp directory to the connector without copying unrelated settings', () => {
  assert.deepEqual(discoveryEnvironment({ TMPDIR: '/example/session dir', EXTRA: 'private' }), {
    TMPDIR: '/example/session dir'
  })
  assert.deepEqual(discoveryEnvironment({}), {})
})
