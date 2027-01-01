import electron from 'electron'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'freesocial-smoke-'))
try {
  for (const pass of ['first', 'restart']) {
    const result = spawnSync(
      electron,
      ['scripts/smoke-entry.mjs', dir, pass, resolve('out/main/index.js')],
      { timeout: 25000, stdio: 'inherit' }
    )
    assert.equal(result.status, 0)
    assert(existsSync(join(dir, 'workspace.sqlite')))
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
