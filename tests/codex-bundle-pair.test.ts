import assert from 'node:assert/strict'
import test from 'node:test'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { directExecutable, canUseAgent } from '../src/shared/agents'
import { saveInventory } from '../src/features/setup/inventory'
import { fixture } from './support'

test('Codex launcher and native executable from one ChatGPT bundle enable the same sync engine', async (t) => {
  if (process.platform === 'win32') return
  const f = fixture(t)
  const brand = (await f.call('workspace.create', { name: 'Sync' })).active
  const root = join(f.dir, 'Applications/ChatGPT.app/Contents/Resources/codex-cli')
  const launcher = join(root, 'bin/codex')
  const binary = join(root, 'CodexCLI.app/Contents/MacOS/codex')
  const locations = [binary, launcher]
  for (const file of locations) {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, '#!/bin/sh\nexit 99\n')
    chmodSync(file, 0o755)
  }
  const inventory = saveInventory(f.app.state.db, [{ id: 'codex', locations, version: null }])
  assert.equal(canUseAgent('codex', inventory, true), true)
  assert.equal(directExecutable('codex', [launcher, binary], false), launcher)
  f.ports.agentPaths = async () => locations
  const binding = await f.call('automation.bind', { brand, engine: 'codex', instance: 'desktop' })
  assert.equal(binding?.engine, 'codex')
  assert.equal(directExecutable('codex', [...locations, '/opt/bin/codex'], false), undefined)
  assert.equal(directExecutable('codex', [binary, '/other' + launcher], false), undefined)
})
