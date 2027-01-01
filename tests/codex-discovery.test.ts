import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { searchAgents } from '../src/features/setup'

test('discovers Codex CLI bundled inside ChatGPT.app and reads codex-package.json without executing it', async (t) => {
  if (process.platform === 'win32') return
  const home = mkdtempSync(join(tmpdir(), 'freesocial-codex-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const bundleRoot = join(home, 'Applications', 'ChatGPT.app', 'Contents', 'Resources', 'codex-cli')
  const binDir = join(bundleRoot, 'bin')
  mkdirSync(binDir, { recursive: true })
  const exe = join(binDir, 'codex')
  writeFileSync(exe, '#!/bin/sh\nexit 99\n')
  chmodSync(exe, 0o755)
  writeFileSync(
    join(bundleRoot, 'codex-package.json'),
    JSON.stringify({ layoutVersion: 1, version: '0.180.0-alpha.5.1', variant: 'codex' })
  )

  const results = await searchAgents({ PATH: '' }, home, undefined, 'codex')
  assert.equal(results.length, 1)
  assert.equal(results[0].id, 'codex')
  assert(
    results[0].locations.some((p) => p.endsWith('/codex-cli/bin/codex')),
    'Expected ChatGPT bundled codex binary to be detected, got: ' + JSON.stringify(results[0].locations)
  )
  if (results[0].locations.length === 1) assert.equal(results[0].version, '0.180.0-alpha.5.1')
})
