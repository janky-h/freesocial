import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  discoverAgentModels,
  parseAgyModelsOutput,
  parseClaudeHelpAliases,
  parseClaudeHelpLevels,
  parseCodebuddyHelpModels,
  parseCursorModelsOutput,
  parseOpencodeModelsOutput
} from '../src/features/setup/models'
import { invocation } from '../src/features/setup/launch'

test('discoverAgentModels reads actual Codex models_cache.json and config.toml and excludes hidden models', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'freesocial-models-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))

  mkdirSync(join(home, '.codex'), { recursive: true })
  writeFileSync(
    join(home, '.codex', 'config.toml'),
    'model = "gpt-6.3-astra"\nmodel_reasoning_effort = "high"\n[projects]\nmodel = "ignored"\n'
  )
  writeFileSync(
    join(home, '.codex', 'models_cache.json'),
    JSON.stringify({
      models: [
        {
          slug: 'gpt-6.2-sol',
          display_name: 'GPT-6.2-Sol',
          visibility: 'list',
          priority: 2,
          default_reasoning_level: 'low',
          supported_reasoning_levels: [
            { effort: 'low', description: 'Fast' },
            { effort: 'high', description: 'Deep' }
          ]
        },
        {
          slug: 'gpt-6.3-astra',
          display_name: 'GPT-6.3-Astra',
          visibility: 'list',
          priority: 1,
          default_reasoning_level: 'medium',
          supported_reasoning_levels: [
            { effort: 'low', description: 'Fast' },
            { effort: 'medium', description: 'Balanced' },
            { effort: 'high', description: 'Deep' },
            { effort: 'xhigh', description: 'Extra deep' }
          ]
        },
        { slug: 'gpt-reserve', display_name: 'GPT-Reserve', visibility: 'hide', priority: 3 }
      ]
    })
  )

  const res = await discoverAgentModels('codex', home)
  assert.equal(res.defaultModel, 'gpt-6.3-astra')
  assert.equal(res.defaultLevel, 'high')
  assert.deepEqual(
    res.models.map((m) => m.id),
    ['gpt-6.3-astra', 'gpt-6.2-sol']
  )
  assert.equal(res.models[0].name, 'GPT-6.3-Astra')
  assert.equal(res.models[0].isDefault, true)
  assert.equal(res.models[0].defaultLevel, 'medium')
  assert.deepEqual(
    res.models[0].levels?.map((l) => l.id),
    ['low', 'medium', 'high', 'xhigh']
  )
  assert.deepEqual(invocation('codex', 'gpt-6.3-astra', 'xhigh').args.slice(0, 5), [
    'exec',
    '-m',
    'gpt-6.3-astra',
    '--effort',
    'xhigh'
  ])
  assert.throws(() => invocation('codex', 'gpt-6.3-astra', '--bad'), /invalid/)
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

test('CLI model parsers and live probe discover models for Antigravity, Cursor, CodeBuddy, Claude, and OpenCode', async (t) => {
  const agy = parseAgyModelsOutput(
    'gemini-4-neon-high\tGemini Neon (High)\nclaude-opus-5-5-high\tClaude Opus 5.5 (High)\n'
  )
  assert.deepEqual(agy, [
    { id: 'gemini-4-neon-high', name: 'Gemini Neon (High)' },
    { id: 'claude-opus-5-5-high', name: 'Claude Opus 5.5 (High)' }
  ])

  const cursor = parseCursorModelsOutput(
    'Available models\n\nauto - Auto (current, default)\ngpt-5.3-codex - Codex 5.3\ngrok-4.7-high - Grok 4.7 High\u200b\u200b\n'
  )
  assert.equal(cursor.defaultModel, null)
  assert.deepEqual(cursor.models, [
    { id: 'gpt-5.3-codex', name: 'Codex 5.3' },
    { id: 'grok-4.7-high', name: 'Grok 4.7 High' }
  ])

  const cb = parseCodebuddyHelpModels(
    '--model <model> Model for the current session. Currently supported: (hy4std, deepseek-v4-pro, glm-5.4)'
  )
  assert.deepEqual(
    cb.map((m) => m.id),
    ['hy4std', 'deepseek-v4-pro', 'glm-5.4']
  )

  const cl = parseClaudeHelpAliases(
    "  --model <model>  Use an alias for the latest model (e.g. 'fable', 'opus', or 'sonnet') or full name."
  )
  assert.deepEqual(
    cl.map((m) => m.id),
    ['fable', 'opus', 'sonnet']
  )
  const clLevels = parseClaudeHelpLevels(
    '  --effort <level>  Effort level for the current session (low, medium, high, xhigh, max)'
  )
  assert.deepEqual(
    clLevels.map((l) => l.id),
    ['low', 'medium', 'high', 'xhigh', 'max']
  )

  const oc = parseOpencodeModelsOutput('openai/gpt-5.4\nanthropic/claude-sonnet-4\n')
  assert.deepEqual(
    oc.map((m) => m.id),
    ['openai/gpt-5.4', 'anthropic/claude-sonnet-4']
  )

  // End-to-end probe against a fake executable for Antigravity
  if (process.platform !== 'win32') {
    const dir = mkdtempSync(join(tmpdir(), 'freesocial-agy-probe-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const fakeAgy = join(dir, 'agy')
    writeFileSync(
      fakeAgy,
      '#!/bin/sh\nif [ "$1" = "models" ]; then\n  printf "gemini-4-neon-high\\tGemini Neon (High)\\nclaude-sonnet-5-5-high\\tClaude Sonnet 5.5 (High)\\n"\nfi\n'
    )
    chmodSync(fakeAgy, 0o755)
    const res = await discoverAgentModels('antigravity', dir, { exe: fakeAgy, skipCache: true })
    assert.equal(res.source, 'agy models')
    assert.deepEqual(
      res.models.map((m) => m.id),
      ['gemini-4-neon-high', 'claude-sonnet-5-5-high']
    )
  }
})
