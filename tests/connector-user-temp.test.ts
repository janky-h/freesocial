import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { connectorEnvironment as environment } from '../src/features/setup/connector'

const inherited = { TMPDIR: '/tmp/private-session', EXTRA: 'private' }

test('macOS discovery uses the user temp directory when the launcher set a private one', async () => {
  const userTemp = '/var/folders/ab/cd/T/'
  assert.deepEqual(await environment(inherited, 'darwin', async () => userTemp + '\n'), {
    TMPDIR: userTemp
  })
  assert.deepEqual(await environment({}, 'darwin', async () => userTemp), { TMPDIR: userTemp })
})

test(
  'the real macOS lookup ignores an inherited private directory',
  { skip: process.platform !== 'darwin' },
  async () => {
    const expected = execFileSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], {
      encoding: 'utf8'
    }).trim()
    assert.deepEqual(await environment(inherited), { TMPDIR: expected })
  }
)

test('other systems and failed lookups keep forwarding only the inherited directory', async () => {
  const kept = { TMPDIR: inherited.TMPDIR }
  assert.deepEqual(await environment(inherited, 'win32', async () => '/unused'), kept)
  assert.deepEqual(await environment(inherited, 'darwin', async () => 'relative'), kept)
  assert.deepEqual(
    await environment(inherited, 'darwin', async () => {
      throw new Error('getconf failed')
    }),
    kept
  )
})
