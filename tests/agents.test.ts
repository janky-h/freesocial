import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { searchAgents } from '../src/features/setup'
test('agent scan reads installation metadata without running a discovered executable', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'fs-scan-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'tools')
  mkdirSync(dir)
  const file = join(dir, process.platform === 'win32' ? 'gemini.cmd' : 'gemini')
  const flag = join(root, 'ran')
  writeFileSync(
    file,
    process.platform === 'win32' ? 'echo test > "' + flag + '"' : '#!/bin/sh\ntouch "' + flag + '"'
  )
  chmodSync(file, 0o755)
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: '@google/gemini-cli', version: '1.2.3' })
  )
  const results = await searchAgents({ PATH: dir }, root)
  assert.equal(results.length, 47)
  const found = results.find((x) => x.id === 'gemini')!
  assert(found.locations.length > 0)
  if (found.locations.length === 1) assert.equal(found.version, '1.2.3')
  assert(!existsSync(flag))
})
