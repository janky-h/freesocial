import electron from 'electron'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'video-smoke-'))
try {
  const result = spawnSync(electron, ['scripts/video-entry.mjs', dir], {
    timeout: 35000,
    stdio: 'inherit'
  })
  assert.equal(result.status, 0)
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
}
