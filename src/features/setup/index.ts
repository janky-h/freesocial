import { z } from 'zod'
import { access, realpath, stat, readFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { homedir } from 'node:os'
import { join, delimiter, isAbsolute, basename, dirname, sep } from 'node:path'
import { operation } from '../../main/runtime/core/operation'
import { tools } from '../../shared/catalog'
import { launchHeld } from '../../shared/types'
import { readInventory, saveInventory, type AgentDetection } from './inventory'
import { discoverAgentModels } from './models'
import { agentFor, directExecutable } from '../../shared/agents'
import { requireThat } from '../../main/runtime/core/storage'
const aliases: Record<string, string[]> = {
  'mistral-vibe': ['vibe'],
  'qwen-code': ['qwen'],
  cursor: ['cursor-agent', 'agent'],
  aug: ['auggie'],
  continue: ['cn'],
  kiro: ['kiro-cli'],
  antigravity: ['agy'],
  rovo: ['acli'],
  'qoder-cn': ['qodercli'],
  qoder: ['qodercli'],
  'mimo-code': ['mimo'],
  'minimax-code': ['minimax'],
  'prime-agent': ['prime'],
  'claude-agent-teams': ['claude'],
  opencode2: ['opencode']
}
const knownPackages: Record<string, string> = {
  claude: '@anthropic-ai/claude-code',
  'claude-agent-teams': '@anthropic-ai/claude-code',
  codebuddy: '@tencent-ai/codebuddy-code',
  dsh: '@deepseek-ai/dsh',
  pi: '@mariozechner/pi-coding-agent',
  codex: '@openai/codex',
  gemini: '@google/gemini-cli',
  opencode: 'opencode-ai',
  'qwen-code': '@qwen-code/qwen-code',
  copilot: '@github/copilot',
  openclaw: 'openclaw'
}
const semver = /^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]{1,50})?$/
async function version(id: string, exe: string) {
  const file = basename(exe)
  if (
    (id === 'claude' || id === 'claude-agent-teams') &&
    basename(dirname(exe)) === 'versions' &&
    basename(dirname(dirname(exe))) === 'claude' &&
    semver.test(file)
  )
    return file
  if (id === 'codex') {
    for (const dir of [dirname(exe), dirname(dirname(exe))]) {
      try {
        const manifest = join(dir, 'codex-package.json')
        const info = await stat(manifest)
        if (!info.isFile() || info.size > 131072) continue
        const parsed = JSON.parse(await readFile(manifest, 'utf8'))
        if (
          parsed.variant === 'codex' &&
          typeof parsed.version === 'string' &&
          semver.test(parsed.version)
        )
          return parsed.version as string
      } catch {
        /* ignore missing bundle metadata */
      }
    }
  }
  const pkg = knownPackages[id]
  if (pkg)
    for (const dir of [dirname(exe), dirname(dirname(exe)), join(dirname(exe), 'node_modules', pkg)]) {
      try {
        const manifest = join(dir, 'package.json')
        const info = await stat(manifest)
        if (!info.isFile() || info.size > 131072) continue
        const parsed = JSON.parse(await readFile(manifest, 'utf8'))
        if (parsed.name === pkg && typeof parsed.version === 'string' && semver.test(parsed.version))
          return parsed.version as string
      } catch {
        /* A standalone binary may have no package metadata. */
      }
    }
  return null
}
// Resolve declared npm entry points without evaluating command wrappers.
async function nodeEntry(dir: string, id: string, name: string) {
  const pkg = knownPackages[id]
  if (!pkg) return
  try {
    const base = join(dir, 'node_modules', pkg)
    const manifest = join(base, 'package.json')
    if ((await stat(manifest)).size > 131072) return
    const meta = JSON.parse(await readFile(manifest, 'utf8'))
    if (meta.name !== pkg) return
    const bin = typeof meta.bin === 'string' ? meta.bin : meta.bin?.[name]
    if (
      typeof bin !== 'string' ||
      isAbsolute(bin) ||
      bin.split(/[\\/]/).includes('..') ||
      !/\.[cm]?js$/i.test(bin)
    )
      return
    const file = await realpath(join(base, bin))
    if (!file.startsWith((await realpath(base)) + sep) || !(await stat(file)).isFile()) return
    return file
  } catch {
    return
  }
}

export async function searchAgents(
  env = process.env,
  home = homedir(),
  signal?: AbortSignal,
  requested?: string
) {
  const win = process.platform === 'win32'
  const dirs = new Set(
    [
      ...(env.PATH || '').split(delimiter),
      join(home, '.local', 'bin'),
      join(home, '.opencode', 'bin'),
      join(home, '.bun', 'bin'),
      ...(win
        ? [join(env.APPDATA || '', 'npm'), join(env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps')]
        : [
            '/usr/local/bin',
            '/opt/homebrew/bin',
            '/Applications/Codex.app/Contents/Resources',
            '/Applications/Codex.app/Contents/Resources/bin',
            '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin',
            join(home, 'Applications', 'Codex.app', 'Contents', 'Resources'),
            join(home, 'Applications', 'Codex.app', 'Contents', 'Resources', 'bin'),
            join(home, 'Applications', 'ChatGPT.app', 'Contents', 'Resources', 'codex-cli', 'bin'),
            join(home, 'Library', 'pnpm')
          ])
    ].filter((s) => isAbsolute(s) && !s.startsWith('\\\\'))
  )
  const inventory: AgentDetection[] = []
  for (const tool of tools) {
    if (requested && requested !== tool.id) continue
    signal?.throwIfAborted()
    const locations = new Set<string>()
    await Promise.all(
      [...dirs].map(async (d) => {
        for (const name of new Set([tool.id, ...(aliases[tool.id] || [])])) {
          if (win) {
            const file = await nodeEntry(d, tool.id, name)
            if (file) locations.add(file)
          }
          for (const suffix of win ? ['.cmd', '.exe', '.ps1', '.bat'] : []) {
            await check(join(d, name + suffix))
          }
          if (!win) await check(join(d, name))
        }
        async function check(file: string) {
          try {
            await access(file, win ? constants.F_OK : constants.X_OK)
            if ((await stat(file)).isFile()) locations.add(await realpath(file))
          } catch {
            /* missing or inaccessible */
          }
        }
      })
    )
    if (tool.id === 'dsh') {
      // Prefer a working user installation. Ignore orphaned desktop launchers.
      for (const path of locations) if (!(await harnessFiles(path))) locations.delete(path)
      if (!locations.size) {
        const root = win ? env.APPDATA : join(home, 'Library', 'Application Support')
        if (root) {
          const file = await nodeEntry(join(root, 'FreeSocial', 'agents', 'dsh'), 'dsh', 'dsh')
          if (file && (await harnessFiles(file))) locations.add(file)
        }
      }
    }
    const found = [...locations].sort()
    const entry =
      found.length === 1
        ? found[0]
        : tool.id === 'codex'
          ? directExecutable(tool.id, found, win)
          : undefined
    inventory.push({
      id: tool.id,
      locations: found,
      version: entry ? await version(tool.id, entry) : null
    })
  }
  return inventory
}
// dsh can also be an unrelated shell tool. Require a recognizable Harness installation,
// including the targets of its desktop-generated launcher, before offering direct use.
export async function harnessFiles(exe: string) {
  const recognized = (path: string) => /[\\/](deepseek-harness|@deepseek-ai)[\\/]/i.test(path)
  if (recognized(exe)) return [exe]
  try {
    if ((await stat(exe)).size > 8192) return
    const match = (await readFile(exe, 'utf8')).match(/^exec "([^"]+)" "([^"]+)" "\$@"\s*$/m)
    if (!match || !isAbsolute(match[1]) || !isAbsolute(match[2]) || !recognized(match[2])) return
    await access(match[1], constants.X_OK)
    await access(match[2], constants.R_OK)
    return [exe, match[1], match[2]]
  } catch {
    return
  }
}
export async function agentPaths(signal: AbortSignal, id: string) {
  const matches = await searchAgents(process.env, homedir(), signal, id)
  return matches[0]?.locations ?? []
}
export const setup = {
  'agent.list': operation(z.strictObject({}), (c) => readInventory(c.db)),
  'agent.scan': operation(z.strictObject({}), async (c) => {
    const results = await searchAgents(process.env, homedir(), c.signal)
    c.signal.throwIfAborted()
    return saveInventory(c.db, results)
  }),
  'agent.models': operation(z.strictObject({ id: z.string().min(1).max(60) }), async (c, a) => {
    requireThat(agentFor(a.id), 'invalid')
    if (c.ports.agentModels) return c.ports.agentModels(a.id)
    const locations = await c.ports.agentPaths(c.signal, a.id).catch(() => [])
    const exe = directExecutable(a.id, locations, process.platform === 'win32')
    return discoverAgentModels(a.id, homedir(), { exe, signal: c.signal })
  }),
  'browser.check': operation(z.strictObject({}), (c) => c.ports.detect(c.signal)),
  'browser.launch': operation(z.strictObject({}), async (c) => {
    const current = await c.ports.detect(c.signal)
    if (!c.ports.launchBrowser || launchHeld(current)) return current
    c.signal.throwIfAborted()
    return c.ports.launchBrowser(c.signal)
  })
}
