import { spawn } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { SAFE_EFFORT_RE, SAFE_MODEL_RE } from '../../shared/agents'

export type AgentModelLevel = {
  id: string
  label: string
  description?: string
}

export type AgentModelOption = {
  id: string
  name: string
  isDefault?: boolean
  defaultLevel?: string
  levels?: AgentModelLevel[]
}

export type AgentModelsResult = {
  agentId: string
  defaultModel: string | null
  defaultLevel?: string | null
  models: AgentModelOption[]
  source: string | null
}

export type DiscoverModelOptions = {
  exe?: string
  signal?: AbortSignal
  skipCache?: boolean
}

const MAX_CONFIG_BYTES = 4 * 1024 * 1024
const MAX_PROBE_BYTES = 256 * 1024
const PROBE_TIMEOUT_MS = 12000
const PROBE_CACHE_TTL_MS = 60000
const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g
const ZERO_WIDTH_RE = /[\u200b-\u200d\ufeff]/g

const probeCache = new Map<string, { at: number; result: AgentModelsResult }>()

function cleanCliText(raw: string) {
  return raw.replace(ANSI_RE, '').replace(ZERO_WIDTH_RE, '')
}

async function runModelProbe(exe: string, args: string[], signal?: AbortSignal): Promise<string | null> {
  const env: NodeJS.ProcessEnv = {}
  for (const k of [
    'PATH',
    'SystemRoot',
    'TMPDIR',
    'TEMP',
    'TMP',
    'HOME',
    'USERPROFILE',
    'LOCALAPPDATA',
    'APPDATA',
    'XDG_CONFIG_HOME'
  ]) {
    if (process.env[k]) env[k] = process.env[k]
  }
  if (process.platform !== 'win32') {
    env.PATH = [
      ...new Set([
        '/opt/homebrew/bin',
        '/usr/local/bin',
        '/usr/bin',
        '/bin',
        ...(env.PATH || '').split(delimiter).filter(Boolean)
      ])
    ].join(delimiter)
  }
  const runSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(PROBE_TIMEOUT_MS)])
    : AbortSignal.timeout(PROBE_TIMEOUT_MS)

  return new Promise<string | null>((resolve) => {
    let out = ''
    let overflow = false
    let failed = false
    let child
    try {
      child = spawn(exe, args, {
        env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
        signal: runSignal,
        killSignal: 'SIGKILL',
        shell: false
      })
    } catch {
      resolve(null)
      return
    }
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (overflow) return
      if (out.length + chunk.length > MAX_PROBE_BYTES) {
        overflow = true
        child.kill('SIGKILL')
        return
      }
      out += chunk
    })
    child.on('error', () => {
      failed = true
    })
    child.once('close', (code) => {
      if (failed || overflow || code !== 0) return resolve(null)
      resolve(cleanCliText(out))
    })
  })
}

export function parseAgyModelsOutput(raw: string): AgentModelOption[] {
  const models: AgentModelOption[] = []
  for (const line of cleanCliText(raw).split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const tabIdx = trimmed.indexOf('\t')
    if (tabIdx > 0) {
      const id = validModel(trimmed.slice(0, tabIdx))
      const name = trimmed.slice(tabIdx + 1).trim()
      if (id) pushUnique(models, id, name || id)
      continue
    }
    const parts = trimmed.split(/\s{2,}/)
    if (parts.length >= 2) {
      const id = validModel(parts[0])
      if (id) pushUnique(models, id, parts.slice(1).join(' ').trim() || id)
    }
  }
  return models
}

export function parseCursorModelsOutput(raw: string): {
  defaultModel: string | null
  models: AgentModelOption[]
} {
  const models: AgentModelOption[] = []
  let defaultModel: string | null = null
  for (const line of cleanCliText(raw).split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const sepIdx = trimmed.indexOf(' - ')
    if (sepIdx <= 0) continue
    const rawId = trimmed.slice(0, sepIdx).trim()
    const rawLabel = trimmed.slice(sepIdx + 3).trim()
    const isCurrent = /\((?:current|default|current,\s*default)\)/i.test(rawLabel)
    const id = validModel(rawId)
    if (!id) continue
    const cleanLabel = rawLabel.replace(/\s*\((?:current|default|current,\s*default)\)\s*/gi, '').trim()
    if (isCurrent && !defaultModel) defaultModel = id
    pushUnique(models, id, cleanLabel || id, isCurrent)
  }
  return { defaultModel, models }
}

export function parseCodebuddyHelpModels(raw: string): AgentModelOption[] {
  const models: AgentModelOption[] = []
  const cleaned = cleanCliText(raw).replace(/\s+/g, ' ')
  const match = cleaned.match(/Currently supported:\s*\(([^)]+)\)/i)
  if (!match) return models
  for (const part of match[1].split(',')) {
    const id = validModel(part)
    if (id) pushUnique(models, id, id)
  }
  return models
}

export function parseClaudeHelpAliases(raw: string): AgentModelOption[] {
  const models: AgentModelOption[] = []
  const cleaned = cleanCliText(raw)
  const blockMatch = cleaned.match(/--model\s+<model>[\s\S]{0,360}/i)
  if (!blockMatch) return models
  const exampleMatch = blockMatch[0].match(/\(e\.g\.\s*([^)]+)\)/i)
  if (!exampleMatch) return models
  const aliasRe = /['"]([a-zA-Z0-9._:/-]{2,64})['"]/g
  let m: RegExpExecArray | null
  while ((m = aliasRe.exec(exampleMatch[1])) !== null) {
    const id = validModel(m[1])
    if (id) pushUnique(models, id, id)
  }
  return models
}

export function parseClaudeHelpLevels(raw: string): AgentModelLevel[] {
  const levels: AgentModelLevel[] = []
  const cleaned = cleanCliText(raw)
  const blockMatch = cleaned.match(/--effort\s+<level>[\s\S]{0,240}/i)
  if (!blockMatch) return levels
  const listMatch = blockMatch[0].match(/\(([^)]+)\)/)
  if (!listMatch) return levels
  for (const part of listMatch[1].split(',')) {
    const id = validEffort(part)
    if (id && !levels.some((l) => l.id === id)) {
      levels.push({ id, label: formatEffortLabel(id) })
    }
  }
  return levels
}

export function parseOpencodeModelsOutput(raw: string): AgentModelOption[] {
  const models: AgentModelOption[] = []
  for (const line of cleanCliText(raw).split(/\r?\n/)) {
    const first = line.trim().split(/\s+/)[0]
    if (!first || !first.includes('/')) continue
    const id = validModel(first)
    if (id) pushUnique(models, id, id)
  }
  return models
}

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

function validEffort(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed || trimmed === 'default' || trimmed === 'auto') return null
  return SAFE_EFFORT_RE.test(trimmed) ? trimmed : null
}

const EFFORT_LABELS: Record<string, string> = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
  ultra: 'Ultra',
  persistent: 'Persistent'
}

function formatEffortLabel(id: string) {
  return EFFORT_LABELS[id.toLowerCase()] || id.charAt(0).toUpperCase() + id.slice(1)
}

function pushUnique(
  out: AgentModelOption[],
  id: string,
  name?: string,
  isDefault = false,
  extra?: Pick<AgentModelOption, 'defaultLevel' | 'levels'>
) {
  const existing = out.find((m) => m.id === id)
  if (existing) {
    if (isDefault) existing.isDefault = true
    if (extra?.defaultLevel && !existing.defaultLevel) existing.defaultLevel = extra.defaultLevel
    if (extra?.levels?.length && !existing.levels?.length) existing.levels = extra.levels
    return
  }
  out.push({
    id,
    name: name?.trim() || id,
    ...(isDefault ? { isDefault: true } : {}),
    ...(extra?.defaultLevel ? { defaultLevel: extra.defaultLevel } : {}),
    ...(extra?.levels?.length ? { levels: extra.levels } : {})
  })
}

async function discoverCodex(home: string): Promise<AgentModelsResult> {
  const models: AgentModelOption[] = []
  let defaultModel: string | null = null
  let defaultLevel: string | null = null
  let source: string | null = null

  const toml = await readText(join(home, '.codex', 'config.toml'))
  if (toml) {
    // Only read top-level model & model_reasoning_effort before any [table] header.
    const topSection = toml.split(/^\s*\[/m)[0] || ''
    const match = topSection.match(/^\s*model\s*=\s*["']([^"']+)["']/m)
    const parsed = validModel(match?.[1])
    if (parsed) {
      defaultModel = parsed
      source = '~/.codex/config.toml'
    }
    const effortMatch = topSection.match(/^\s*model_reasoning_effort\s*=\s*["']([^"']+)["']/m)
    const parsedEffort = validEffort(effortMatch?.[1])
    if (parsedEffort) defaultLevel = parsedEffort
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
      const levels: AgentModelLevel[] = []
      if (Array.isArray(m.supported_reasoning_levels)) {
        for (const lvl of m.supported_reasoning_levels) {
          if (!lvl || typeof lvl !== 'object') continue
          const rec = lvl as Record<string, unknown>
          const eff = validEffort(rec.effort ?? rec.id)
          if (!eff || levels.some((x) => x.id === eff)) continue
          const description =
            typeof rec.description === 'string' && rec.description.trim()
              ? rec.description.trim()
              : undefined
          levels.push({
            id: eff,
            label: formatEffortLabel(eff),
            ...(description ? { description } : {})
          })
        }
      }
      const modelDefaultLevel = validEffort(m.default_reasoning_level) || undefined
      pushUnique(models, slug, display, slug === defaultModel, {
        ...(modelDefaultLevel ? { defaultLevel: modelDefaultLevel } : {}),
        ...(levels.length ? { levels } : {})
      })
    }
    if (models.length) source = '~/.codex/models_cache.json'
  }

  if (defaultModel && !models.some((m) => m.id === defaultModel)) {
    models.unshift({
      id: defaultModel,
      name: defaultModel,
      isDefault: true,
      ...(defaultLevel ? { defaultLevel } : {})
    })
  }
  return { agentId: 'codex', defaultModel, defaultLevel, models, source }
}

async function discoverClaude(
  agentId: string,
  home: string,
  opts?: DiscoverModelOptions
): Promise<AgentModelsResult> {
  const models: AgentModelOption[] = []
  let defaultModel: string | null = null
  let defaultLevel: string | null = null
  let source: string | null = null

  for (const rel of ['.claude/settings.local.json', '.claude/settings.json']) {
    const data = await readJson(join(home, rel))
    if (!data) continue
    const env =
      data.env && typeof data.env === 'object' && !Array.isArray(data.env)
        ? (data.env as Record<string, unknown>)
        : null
    const eff = validEffort(data.effort ?? data.effortLevel)
    if (eff && !defaultLevel) defaultLevel = eff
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
  if (opts?.exe) {
    const help = await runModelProbe(opts.exe, ['--help'], opts.signal)
    if (help) {
      const levels = parseClaudeHelpLevels(help)
      const aliases = parseClaudeHelpAliases(help)
      for (const item of aliases) {
        pushUnique(models, item.id, item.name, item.id === defaultModel, { levels })
      }
      if (levels.length) {
        for (const m of models) {
          if (!m.levels?.length) m.levels = levels
        }
      }
      if (aliases.length) source ||= 'claude --help'
    }
  }
  return { agentId, defaultModel, defaultLevel, models, source }
}

async function discoverCursor(home: string, opts?: DiscoverModelOptions): Promise<AgentModelsResult> {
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
  if (opts?.exe) {
    const out = await runModelProbe(opts.exe, ['models'], opts.signal)
    if (out) {
      const parsed = parseCursorModelsOutput(out)
      if (!defaultModel && parsed.defaultModel) defaultModel = parsed.defaultModel
      for (const m of parsed.models) {
        pushUnique(models, m.id, m.name, m.isDefault || m.id === defaultModel)
      }
      if (parsed.models.length) source = 'cursor-agent models'
    }
  }
  return { agentId: 'cursor', defaultModel, models, source }
}

async function discoverAntigravity(
  home: string,
  opts?: DiscoverModelOptions
): Promise<AgentModelsResult> {
  const base = await discoverJsonModelConfig('antigravity', home, [
    '.gemini/antigravity/settings.json',
    '.gemini/antigravity-cli/settings.json'
  ])
  const models = [...base.models]
  const defaultModel = base.defaultModel
  let source = base.source

  if (opts?.exe) {
    const out = await runModelProbe(opts.exe, ['models'], opts.signal)
    if (out) {
      const live = parseAgyModelsOutput(out)
      for (const m of live) pushUnique(models, m.id, m.name, m.id === defaultModel)
      if (live.length) source = 'agy models'
    }
  }
  return { agentId: 'antigravity', defaultModel, models, source }
}

async function discoverCodebuddy(home: string, opts?: DiscoverModelOptions): Promise<AgentModelsResult> {
  const base = await discoverJsonModelConfig('codebuddy', home, ['.codebuddy/settings.json'])
  const models = [...base.models]
  const defaultModel = base.defaultModel
  let source = base.source

  if (opts?.exe) {
    const help = await runModelProbe(opts.exe, ['--help'], opts.signal)
    if (help) {
      const supported = parseCodebuddyHelpModels(help)
      for (const m of supported) pushUnique(models, m.id, m.name, m.id === defaultModel)
      if (supported.length) source = 'codebuddy --help'
    }
  }
  return { agentId: 'codebuddy', defaultModel, models, source }
}

async function discoverOpencode(
  agentId: string,
  home: string,
  opts?: DiscoverModelOptions
): Promise<AgentModelsResult> {
  const base = await discoverJsonModelConfig(agentId, home, [
    '.config/opencode/opencode.json',
    '.config/opencode/opencode.jsonc'
  ])
  const models = [...base.models]
  const defaultModel = base.defaultModel
  let source = base.source

  if (opts?.exe) {
    const out = await runModelProbe(opts.exe, ['models'], opts.signal)
    if (out) {
      const live = parseOpencodeModelsOutput(out)
      for (const m of live) pushUnique(models, m.id, m.name, m.id === defaultModel)
      if (live.length) source = 'opencode models'
    }
  }
  return { agentId, defaultModel, models, source }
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
  home = homedir(),
  opts?: DiscoverModelOptions
): Promise<AgentModelsResult> {
  const cacheKey = opts?.exe ? `${agentId}\0${home}\0${opts.exe}` : ''
  if (cacheKey && !opts?.skipCache) {
    const cached = probeCache.get(cacheKey)
    if (cached && Date.now() - cached.at < PROBE_CACHE_TTL_MS) return cached.result
  }
  let result: AgentModelsResult
  switch (agentId) {
    case 'codex':
      result = await discoverCodex(home)
      break
    case 'claude':
    case 'claude-agent-teams':
      result = await discoverClaude(agentId, home, opts)
      break
    case 'cursor':
      result = await discoverCursor(home, opts)
      break
    case 'dsh':
      result = await discoverDsh(home)
      break
    case 'gemini':
      result = await discoverJsonModelConfig('gemini', home, ['.gemini/settings.json'])
      break
    case 'qwen-code':
      result = await discoverJsonModelConfig('qwen-code', home, ['.qwen/settings.json'])
      break
    case 'codebuddy':
      result = await discoverCodebuddy(home, opts)
      break
    case 'pi':
      result = await discoverJsonModelConfig('pi', home, ['.pi/agent/settings.json'])
      break
    case 'antigravity':
      result = await discoverAntigravity(home, opts)
      break
    case 'opencode':
    case 'opencode2':
      result = await discoverOpencode(agentId, home, opts)
      break
    default:
      result = { agentId, defaultModel: null, models: [], source: null }
  }
  if (cacheKey && result.models.length > 0) {
    probeCache.set(cacheKey, { at: Date.now(), result })
  }
  return result
}
