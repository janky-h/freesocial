import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { selectConnector } from '../src/features/setup/connectorSelection'
import descriptor from '../src/features/setup/connector-build.json'
import { browserResult } from '../src/features/setup/browser'

test('a bad first installation cannot mask a later verified connector', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'connector-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const paths = ['unknown', 'previous', 'preferred'].map((name) => join(root, name))
  const releases = ['preferred', 'previous'].map((value) => ({
    version: value,
    sha256: createHash('sha256').update(value).digest('hex')
  }))
  for (const [i, value] of ['unknown', 'previous', 'preferred'].entries())
    await writeFile(paths[i], value, { mode: 0o700 })
  assert.equal(await selectConnector(paths, releases), paths[2])
  await writeFile(paths[2], 'changed')
  assert.equal(await selectConnector(paths, releases), paths[1])
  await writeFile(paths[1], 'changed')
  await assert.rejects(selectConnector(paths, releases), { message: 'browser-incompatible' })
  await assert.rejects(selectConnector([join(root, 'missing')], releases), {
    message: 'browser-incompatible'
  })
})

test('each supported target prefers 2.1.12 and retains a distinct 2.1.11 pin', () => {
  assert.equal(descriptor.builds.length, 5)
  for (const build of descriptor.builds) {
    assert.deepEqual(
      build.releases.map((r) => r.version),
      ['2.1.12', '2.1.12', '2.1.11']
    )
    assert.equal(new Set(build.releases.map((r) => r.sha256)).size, build.releases.length)
    for (const release of build.releases) assert.match(release.sha256, /^[a-f0-9]{64}$/)
  }
})

test('a locally installed browser does not hide a connector incompatibility', () => {
  const status = browserResult({ status: 'browser-incompatible', instances: [] }, 'detected')
  assert.equal(status.status, 'browser-incompatible')
  assert.equal(status.installation, 'detected')
})
