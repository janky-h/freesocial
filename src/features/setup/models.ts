import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { SAFE_MODEL_RE } from '../../shared/agents'

export type AgentModelOption = {
  id: string
  name: string
  isDefault?: boolean
}

export type AgentModelsResult = {
  agentId: string
  defaultModel: string | null
  models: AgentModelOption[]
  source: string | null
}

const MAX_CONFIG_BYTES = 4 * 1024 * 1024

async function readText(path: string): Promise<string | null> {
  const info = await stat(path).catch(() => null)
  if (!info?.isFile() || info.size <= 0 || info.size > MAX_CONFIG_BYTES) return null
  return readFile(path, 'utf8').catch(() => null)
}

async function readJson(path: string): Promise<Record<string, unknown> | null> {
  const raw = await readText(path)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function validModel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'default' || trimmed === 'auto') return null
  return SAFE_MODEL_RE.test(trimmed) ? trimmed : null
}

function pushUnique(out: AgentModelOption[], id: string, name?: string, isDefault = false) {
  const existing = out.find((m) => m.id === id)
  if (existing) {
    if (isDefault) existing.isDefault = true
    return
  }
  out.push({ id, name: name?.trim() || id, ...(isDefault ? { isDefault: true } : {}) })
}

async function discoverCodex(home: string): Promise<AgentModelsResult> {
  const models: AgentModelOption[] = []
  let defaultModel: string | null = null
  let source: string | null = null

  const toml = await readText(join(home, '.codex', 'config.toml'))
  if (toml) {
    // Only read top-level model = "..." before any [table] header.
    const topSection = toml.split(/^\s*\[/m)[0] || ''
    const match = topSection.match(/^\s*model\s*=\s*["']([^"']+)["']/m)
    const parsed = validModel(match?.[1])
    if (parsed) {
      defaultModel = parsed
      source = '~/.codex/config.toml'
    }
  }

  const cache = await readJson(join(home, '.codex', 'models_cache.json'))
  if (cache && Array.isArray(cache.models)) {
    const entries = cache.models
      .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object')
      .filter((m) => m.visibility !== 'hide')
      .sort((a, b) => Number(a.priority ?? 999) - Number(b.priority ?? 999))
    for (const m of entries) {
      const slug = validModel(m.slug ?? m.id)
      if (!slug) continue
      const display =
        typeof m.display_name === 'string' && m.display_name.trim() ? m.display_name.trim() : slug
      pushUnique(models, slug, display, slug === defaultModel)
    }
    if (models.length) source = '~/.codex/models_cache.json'
  }

  if (defaultModel && !models.some((m) => m.id === defaultModel)) {
    models.unshift({ id: defaultModel, name: defaultModel, isDefault: true })
  }
  return { agentId: 'codex', defaultModel, models, source }
}

async function discoverClaude(agentId: string, home: string): Promise<AgentModelsResult> {
  const models: AgentModelOption[] = []
  let defaultModel: string | null = null
  let source: string | null = null

  for (const rel of ['.claude/settings.local.json', '.claude/settings.json']) {
    const data = await readJson(join(home, rel))
    if (!data) continue
    const env =
      data.env && typeof data.env === 'object' && !Array.isArray(data.env)
        ? (data.env as Record<string, unknown>)
        : null
    const m = validModel(data.model) || validModel(env?.ANTHROPIC_MODEL)
    if (m) {
      if (!defaultModel) defaultModel = m
      pushUnique(models, m, m, m === defaultModel)
      source ||= '~/' + rel
    }
    if (Array.isArray(data.availableModels)) {
      for (const item of data.availableModels) {
        const id = validModel(item)
        if (id) {
          pushUnique(models, id, id, id === defaultModel)
          source ||= '~/' + rel
        }
      }
    }
  }
  return { agentId, defaultModel, models, source }
}

async function discoverCursor(home: string): Promise<AgentModelsResult> {
  const models: AgentModelOption[] = []
  let defaultModel: string | null = null
  let source: string | null = null
  const data = await readJson(join(home, '.cursor', 'cli-config.json'))
  if (data) {
    const modelObj =
      data.model && typeof data.model === 'object' ? (data.model as Record<string, unknown>) : null
    const selectedObj =
      data.selectedModel && typeof data.selectedModel === 'object'
        ? (data.selectedModel as Record<string, unknown>)
        : null
    const active = validModel(modelObj?.modelId) || validModel(selectedObj?.modelId)
    if (active) {
      defaultModel = active
      const label =
        typeof modelObj?.displayName === 'string' && modelObj.displayName.trim()
          ? modelObj.displayName.trim()
          : active
      pushUnique(models, active, label, true)
      source = '~/.cursor/cli-config.json'
    }
    if (Array.isArray(data.modelSelectionHistory)) {
      for (const item of data.modelSelectionHistory) {
        const id = validModel(item)
        if (id) {
          pushUnique(models, id, id, id === defaultModel)
          source ||= '~/.cursor/cli-config.json'
        }
      }
    }
  }
  return { agentId: 'cursor', defaultModel, models, source }
}

async function discoverJsonModelConfig(
  agentId: string,
  home: string,
  relPaths: string[]
): Promise<AgentModelsResult> {
  const models: AgentModelOption[] = []
  let defaultModel: string | null = null
  let source: string | null = null

  for (const rel of relPaths) {
    const data = await readJson(join(home, rel))
    if (!data) continue
    const modelField = data.model
    const direct =
      validModel(modelField) ||
      validModel(data.defaultModel) ||
      (modelField && typeof modelField === 'object' && !Array.isArray(modelField)
        ? validModel(
            (modelField as Record<string, unknown>).name ?? (modelField as Record<string, unknown>).id
          )
        : null)
    if (direct) {
      if (!defaultModel) defaultModel = direct
      pushUnique(models, direct, direct, direct === defaultModel)
      source ||= '~/' + rel
    }
    const listField = data.availableModels ?? data.models
    if (Array.isArray(listField)) {
      for (const item of listField) {
        const id =
          validModel(item) ||
          (item && typeof item === 'object'
            ? validModel((item as Record<string, unknown>).id ?? (item as Record<string, unknown>).name)
            : null)
        if (id) {
          const name =
            item &&
            typeof item === 'object' &&
            typeof (item as Record<string, unknown>).displayName === 'string'
              ? String((item as Record<string, unknown>).displayName)
              : id
          pushUnique(models, id, name, id === defaultModel)
          source ||= '~/' + rel
        }
      }
    }
  }
  return { agentId, defaultModel, models, source }
}

async function discoverDsh(home: string): Promise<AgentModelsResult> {
  const base = await discoverJsonModelConfig('dsh', home, ['.dsh/settings.json'])
  const models = [...base.models]
  let defaultModel = base.defaultModel
  let source = base.source

  for (const rel of ['.dsh/cordis.patch.yml', '.dsh/profiles/web/cordis.patch.yml']) {
    const raw = await readText(join(home, rel))
    if (!raw) continue
    for (const line of raw.split(/\r?\n/)) {
      if (/key|token|secret|password|auth/i.test(line)) continue
      const match = line.match(/^\s*(?:defaultModel|model)\s*:\s*["']?([^"'\s#]+)["']?\s*$/)
      const id = validModel(match?.[1])
      if (id) {
        if (!defaultModel) defaultModel = id
        pushUnique(models, id, id, id === defaultModel)
        source ||= '~/' + rel
      }
    }
  }
  return { agentId: 'dsh', defaultModel, models, source }
}

export async function discoverAgentModels(
  agentId: string,
  home = homedir()
): Promise<AgentModelsResult> {
  switch (agentId) {
    case 'codex':
      return discoverCodex(home)
    case 'claude':
    case 'claude-agent-teams':
      return discoverClaude(agentId, home)
    case 'cursor':
      return discoverCursor(home)
    case 'dsh':
      return discoverDsh(home)
    case 'gemini':
      return discoverJsonModelConfig('gemini', home, ['.gemini/settings.json'])
    case 'qwen-code':
      return discoverJsonModelConfig('qwen-code', home, ['.qwen/settings.json'])
    case 'codebuddy':
      return discoverJsonModelConfig('codebuddy', home, ['.codebuddy/settings.json'])
    case 'pi':
      return discoverJsonModelConfig('pi', home, ['.pi/agent/settings.json'])
    case 'antigravity':
      return discoverJsonModelConfig('antigravity', home, ['.gemini/antigravity/settings.json'])
    case 'opencode':
    case 'opencode2':
      return discoverJsonModelConfig(agentId, home, [
        '.config/opencode/opencode.json',
        '.config/opencode/opencode.jsonc'
      ])
    default:
      return { agentId, defaultModel: null, models: [], source: null }
  }
}
