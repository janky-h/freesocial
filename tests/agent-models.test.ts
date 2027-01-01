import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { discoverAgentModels } from '../src/features/setup/models'

test('discoverAgentModels reads actual Codex models_cache.json and config.toml and excludes hidden models', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'freesocial-models-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))

  mkdirSync(join(home, '.codex'), { recursive: true })
  writeFileSync(
    join(home, '.codex', 'config.toml'),
    'model = "gpt-6.3-astra"\n[projects]\nmodel = "ignored"\n'
  )
  writeFileSync(
    join(home, '.codex', 'models_cache.json'),
    JSON.stringify({
      models: [
        { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', visibility: 'list', priority: 2 },
        { slug: 'gpt-6.3-astra', display_name: 'GPT-6.3-Astra', visibility: 'list', priority: 1 },
        { slug: 'gpt-reserve', display_name: 'GPT-Reserve', visibility: 'hide', priority: 3 }
      ]
    })
  )

  const res = await discoverAgentModels('codex', home)
  assert.equal(res.defaultModel, 'gpt-6.3-astra')
  assert.deepEqual(
    res.models.map((m) => m.id),
    ['gpt-6.3-astra', 'gpt-6.2-sol']
  )
  assert.equal(res.models[0].name, 'GPT-6.3-Astra')
  assert.equal(res.models[0].isDefault, true)
})

test('discoverAgentModels returns empty list (never invented presets) when an agent has no local model config', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'freesocial-empty-models-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))

  for (const id of ['codex', 'claude', 'gemini', 'cursor', 'dsh', 'codebuddy']) {
    const res = await discoverAgentModels(id, home)
    assert.deepEqual(res.models, [])
    assert.equal(res.defaultModel, null)
  }

  // Claude local settings.json model is discovered when configured
  mkdirSync(join(home, '.claude'), { recursive: true })
  writeFileSync(
    join(home, '.claude', 'settings.json'),
    JSON.stringify({ model: 'claude-custom-local', availableModels: ['claude-alt-1'] })
  )
  const claude = await discoverAgentModels('claude', home)
  assert.equal(claude.defaultModel, 'claude-custom-local')
  assert.deepEqual(
    claude.models.map((m) => m.id),
    ['claude-custom-local', 'claude-alt-1']
  )
})
