import { spawn } from 'node:child_process'
import { homedir, tmpdir } from 'node:os'
import {
  lstat,
  mkdtemp,
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import { basename, delimiter, extname, join, sep } from 'node:path'
import { Issue, requireThat } from '../../main/runtime/core/storage'
import { SAFE_EFFORT_RE, SAFE_MODEL_RE } from '../../shared/agents'

export type AgentArtifact = { name: string; mime: string; bytes: Uint8Array }
export type LocalLaunch = {
  id: string
  exe: string
  node?: string
  model?: string
  effort?: string
  onArtifact?: (artifact: AgentArtifact) => void
}
export async function localLaunch(id: string, exe: string): Promise<LocalLaunch> {
  if (!/\.[cm]?js$/i.test(exe)) return { id, exe }
  // Use a full Node runtime for the Harness CLI. Its package requires modern Node.
  if (id === 'dsh' && process.platform === 'darwin') {
    for (const path of ['/usr/local/bin/node', '/opt/homebrew/bin/node']) {
      if (
        await stat(path)
          .then((info) => info.isFile())
          .catch(() => false)
      )
        return { id, exe, node: path }
    }
  }
  return { id, exe, node: process.execPath }
}
// The headless bundle is restricted to native mode with the action providers disabled.
const disabledRows = [
  'tool-registry-ptc',
  'tool-bash',
  'tool-pwsh',
  'tool-fs',
  'tool-fs-search',
  'tool-web',
  'tool-subagent',
  'tool-subagent-fork',
  'tool-subagent-control',
  'tool-agent-team',
  'tool-skill',
  'tool-jobs',
  'tool-goal',
  'tool-todo',
  'tool-plugin-manager',
  'mcp-resources',
  'session-log-deepseek',
  'skill-filesystem',
  'agent-instructions'
]
export function invocation(id: string, model?: string, effort?: string) {
  const cleanModel = model?.trim() || undefined
  if (cleanModel) requireThat(SAFE_MODEL_RE.test(cleanModel), 'invalid')
  const cleanEffort = effort?.trim().toLowerCase() || undefined
  if (cleanEffort) requireThat(SAFE_EFFORT_RE.test(cleanEffort), 'invalid')
  const modelFlag = cleanModel ? ['--model', cleanModel] : []
  const shortModelFlag = cleanModel ? ['-m', cleanModel] : []
  const effortFlag = cleanEffort ? ['--effort', cleanEffort] : []
  const text = [
    '--print',
    '--no-session-persistence',
    '--tools',
    '',
    '--strict-mcp-config',
    '--setting-sources',
    '',
    '--output-format',
    'text'
  ]
  switch (id) {
    case 'claude':
    case 'claude-agent-teams':
      // The teams variant uses the same CLI in single-coordinator mode.
      return {
        args: [
          ...modelFlag,
          ...effortFlag,
          '--safe-mode',
          '--restricted',
          '--disable-slash-commands',
          '--disallowedTools',
          '*',
          ...text
        ],
        credential: 'ANTHROPIC_API_KEY'
      }
    case 'pi':
      return {
        args: [
          ...modelFlag,
          '--print',
          '--no-session',
          '--no-tools',
          '--no-extensions',
          '--no-skills',
          '--no-prompt-templates'
        ],
        credential: 'ANTHROPIC_API_KEY'
      }
    case 'qwen-code':
      return {
        args: [
          ...modelFlag,
          '--safe-mode',
          '--max-tool-calls',
          '0',
          '--output-format',
          'text',
          '--prompt',
          'Respond only to the supplied text.'
        ],
        credential: 'DASHSCOPE_API_KEY'
      }
    case 'gemini':
      return {
        args: [
          ...shortModelFlag,
          '--policy',
          './text-only.toml',
          '--extensions',
          '',
          '--allowed-mcp-server-names',
          '',
          '--output-format',
          'json',
          '-p',
          'Respond only to the supplied text.'
        ],
        credential: 'GEMINI_API_KEY'
      }
    case 'codebuddy':
      return {
        args: [...modelFlag, ...text, '--permission-mode', 'dontAsk'],
        credential: 'CODEBUDDY_API_KEY'
      }
    case 'codex':
      return {
        args: [
          'exec',
          ...shortModelFlag,
          ...effortFlag,
          '--json',
          '--ignore-user-config',
          '--ignore-rules',
          '--skip-git-repo-check',
          '--ephemeral',
          '--sandbox',
          'read-only',
          '--web-search',
          'disabled',
          '--no-subagents',
          '--no-read-memories',
          '-c',
          'approval_policy="never"',
          '-c',
          'features.shell_tool=false',
          '-c',
          'features.unified_exec=false',
          '-c',
          'features.sleep_tool=false',
          '-c',
          'features.apps=false',
          '-c',
          'features.hooks=false',
          '-c',
          'mcp_servers={}',
          '-'
        ],
        credential: 'CODEX_API_KEY'
      }
    case 'dsh':
      return {
        args: [
          'headless',
          ...modelFlag,
          '--patch',
          './text-only.yml',
          '--permission-mode',
          'read-only',
          '--approval-policy',
          'never',
          '-'
        ],
        credential: 'DEEPSEEK_API_KEY'
      }
    case 'cursor':
      return {
        args: [
          ...modelFlag,
          '--print',
          '--mode',
          'ask',
          '--sandbox',
          'enabled',
          '--output-format',
          'text'
        ],
        credential: 'CURSOR_API_KEY'
      }
    case 'antigravity':
      return {
        args: [
          ...modelFlag,
          '--no-server',
          '--mode',
          'plan',
          '--disable-slash-commands',
          '--sandbox',
          '--settings',
          JSON.stringify({
            permissions: {
              deny: [
                'read_file(*)',
                'write_file(*)',
                'command(*)',
                'read_url(*)',
                'execute_url(*)',
                'mcp(*)'
              ]
            }
          }),
          '--input-format',
          'stream-json',
          '--output-format',
          'stream-json'
        ],
        credential: 'GEMINI_API_KEY'
      }
    default:
      throw new Issue('unsupported')
  }
}

const ARTIFACT_MIMES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.html': 'text/html',
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime'
}
const MAX_COLLECTED_ARTIFACTS = 12
const MAX_COLLECTED_ARTIFACT_BYTES = 48 * 1024 * 1024
const SAFE_THREAD_ID_RE = /^[A-Za-z0-9_-]{8,128}$/
const INTERNAL_CWD_NAMES = new Set(['text-only.toml', 'text-only.yml', 'harness', '.cursor'])

export function parseCodexJsonl(raw: string): { threadId: string | null; text: string } | null {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (!lines.length) return null
  let sawEvent = false
  let threadId: string | null = null
  let finalText = ''
  let lastAgentText = ''
  for (const line of lines) {
    if (!line.startsWith('{')) continue
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(line) as Record<string, unknown>
    } catch {
      continue
    }
    const type = typeof parsed.type === 'string' ? parsed.type : ''
    if (!type) continue
    if (type === 'thread.started' && typeof parsed.thread_id === 'string') {
      sawEvent = true
      threadId = parsed.thread_id
    } else if (type === 'turn.started' || type === 'turn.completed') {
      sawEvent = true
    } else if (type === 'item.completed' && parsed.item && typeof parsed.item === 'object') {
      sawEvent = true
      const item = parsed.item as Record<string, unknown>
      if (item.type === 'agent_message' && typeof item.text === 'string') {
        const cleaned = item.text.trim()
        if (cleaned) {
          lastAgentText = cleaned
          if (item.phase === 'final_answer') finalText = cleaned
        }
      }
    }
  }
  if (!sawEvent) return null
  return { threadId, text: finalText || lastAgentText }
}

async function collectDirArtifacts(
  dir: string,
  emit: (artifact: AgentArtifact) => void,
  state: { count: number },
  skipNames: Set<string>,
  depth = 0
) {
  if (depth > 2 || state.count >= MAX_COLLECTED_ARTIFACTS) return
  let rootReal: string
  try {
    rootReal = await realpath(dir)
  } catch {
    return
  }
  const entries = await readdir(rootReal, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (state.count >= MAX_COLLECTED_ARTIFACTS) break
    if (entry.name.startsWith('.') || skipNames.has(entry.name)) continue
    const full = join(rootReal, entry.name)
    const linkInfo = await lstat(full).catch(() => null)
    if (!linkInfo || linkInfo.isSymbolicLink()) continue
    if (linkInfo.isDirectory()) {
      await collectDirArtifacts(full, emit, state, new Set(), depth + 1)
      continue
    }
    if (!linkInfo.isFile() || linkInfo.size <= 0 || linkInfo.size > MAX_COLLECTED_ARTIFACT_BYTES) {
      continue
    }
    const real = await realpath(full).catch(() => null)
    if (!real || !real.startsWith(rootReal + sep)) continue
    const ext = extname(entry.name).toLowerCase()
    const mime = ARTIFACT_MIMES[ext]
    if (!mime) continue
    const bytes = await readFile(real).catch(() => null)
    if (!bytes || !bytes.byteLength) continue
    emit({ name: basename(entry.name), mime, bytes: new Uint8Array(bytes) })
    state.count++
  }
}

export function agentOutput(id: string, raw: string) {
  let result = raw.trim()
  if (id === 'codex') {
    const parsed = parseCodexJsonl(result)
    if (parsed) result = parsed.text.trim()
  }
  if (id === 'gemini') {
    try {
      const message = JSON.parse(result)
      requireThat(!message.error && typeof message.response === 'string', 'agent-unavailable')
      result = message.response.trim()
    } catch {
      throw new Issue('agent-unavailable')
    }
  }
  if (id === 'antigravity') {
    try {
      const events = result
        .split(/\r?\n/)
        .map((line) => JSON.parse(line))
        .filter((e) => e.event === 'result')
      requireThat(events.length === 1 && events[0].result.status === 'SUCCESS', 'agent-unavailable')
      result = events[0].result.response.trim()
    } catch {
      throw new Issue('agent-unavailable')
    }
  }
  requireThat(result.length > 0 && result.length <= 250000, 'agent-unavailable')
  return result
}

export async function runAgent(
  signal: AbortSignal,
  { id, exe, node, model, effort, onArtifact }: LocalLaunch,
  text: string,
  key?: string,
  timeoutMs = 600000
) {
  const { args, credential } = invocation(id, model, effort)
  const cwd = await mkdtemp(join(tmpdir(), 'freesocial-engine-'))
  try {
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
      'CODEX_HOME',
      credential
    ]) {
      if (process.env[k]) env[k] = process.env[k]
    }
    if (key) env[credential] = key
    if (node === process.execPath && process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1'
    if (id === 'gemini') {
      await writeFile(
        join(cwd, 'text-only.toml'),
        '[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n',
        { mode: 0o600 }
      )
      env.GEMINI_CLI_HOME = cwd
    }
    if (process.platform !== 'win32')
      env.PATH = [
        ...new Set([
          '/opt/homebrew/bin',
          '/usr/local/bin',
          '/usr/bin',
          '/bin',
          ...(env.PATH || '').split(delimiter).filter(Boolean)
        ])
      ].join(delimiter)
    if (id === 'dsh') {
      env.DSH_HOME = join(cwd, 'harness')
      env.DSH_TELEMETRY_MODE = 'DISABLED'
      await mkdir(env.DSH_HOME, { mode: 0o700 })
      const patch = [
        ...disabledRows.map((id) => ({ id, disabled: true })),
        { id: 'tool-registry-native', disabled: false }
      ]
      await writeFile(join(cwd, 'text-only.yml'), JSON.stringify(patch), { mode: 0o600 })
    }
    if (id === 'cursor') {
      const dir = join(cwd, '.cursor')
      await mkdir(dir, { mode: 0o700 })
      const config = JSON.stringify({
        permissions: {
          allow: [],
          deny: ['Shell(*)', 'Read(**)', 'Write(**)', 'WebFetch(*)', 'WebSearch(*)', 'Mcp(*)']
        }
      })
      await writeFile(join(dir, 'cli.json'), config, { mode: 0o600 })
      await writeFile(join(dir, 'cli-config.json'), config, { mode: 0o600 })
      env.CURSOR_CONFIG_DIR = dir
      env.HOME = cwd
      env.USERPROFILE = cwd
    }
    signal.throwIfAborted()
    const runSignal = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
    const input =
      id === 'antigravity' ? JSON.stringify({ event: 'user', message: { content: text } }) + '\n' : text
    const output = await new Promise<string>((resolve, reject) => {
      const child = spawn(node || exe, node ? [exe, ...args] : args, {
        env,
        cwd,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
        signal: runSignal,
        killSignal: 'SIGKILL',
        shell: false
      })
      let raw = '',
        failed = false,
        overflow = false
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        if (failed) return
        if (raw.length + chunk.length > 1_000_000) {
          failed = true
          overflow = true
          child.kill('SIGKILL')
          return
        }
        raw += chunk
      })
      child.on('error', () => {
        failed = true
      })
      child.stdin.on('error', () => {
        failed = true
        child.kill('SIGKILL')
      })
      child.once('close', (code) => {
        if (runSignal.aborted) {
          const reason = (signal.aborted ? signal.reason : runSignal.reason) as
            { name?: string } | undefined
          return reject(new Issue(reason?.name === 'TimeoutError' ? 'timeout' : 'canceled'))
        }
        if (overflow) return reject(new Issue('size'))
        if (failed || code !== 0) return reject(new Issue('agent-unavailable'))
        resolve(raw)
      })
      child.stdin.end(input)
    })
    const finalReply = agentOutput(id, output)
    if (onArtifact) {
      const state = { count: 0 }
      if (id === 'codex') {
        const parsed = parseCodexJsonl(output)
        if (parsed?.threadId && SAFE_THREAD_ID_RE.test(parsed.threadId)) {
          const codexHome = env.CODEX_HOME || join(env.HOME || homedir(), '.codex')
          await collectDirArtifacts(
            join(codexHome, 'generated_images', parsed.threadId),
            onArtifact,
            state,
            new Set()
          )
        }
      }
      await collectDirArtifacts(cwd, onArtifact, state, INTERNAL_CWD_NAMES)
    }
    return finalReply
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}
