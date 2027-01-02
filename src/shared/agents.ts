import { tools } from './catalog'

export const agentFor = (key: string) => tools.find((tool) => tool.id === key)

export const directKinds = [
  'claude',
  'claude-agent-teams',
  'codex',
  'codebuddy',
  'antigravity',
  'dsh',
  'pi',
  'qwen-code',
  'gemini',
  'cursor'
] as const
export type DirectKind = (typeof directKinds)[number]
export const supportsDirect = (id: string): id is DirectKind =>
  (directKinds as readonly string[]).includes(id)

// The renderer sends a catalog key only. Paths and arguments never cross this input boundary.
export function directExecutable(id: string, paths: string[], windows: boolean) {
  if (!supportsDirect(id)) return
  const candidates = paths.filter(
    (path) => !windows || /\.exe$/i.test(path) || /[\\/]node_modules[\\/].+\.[cm]?js$/i.test(path)
  )
  if (id === 'codex' && !windows && candidates.length === 2) {
    // ChatGPT's bin/codex launcher runs the nested binary, which may also be on PATH.
    const launcher = candidates.find((path) =>
      path.endsWith('/ChatGPT.app/Contents/Resources/codex-cli/bin/codex')
    )
    if (
      launcher &&
      candidates.includes(launcher.slice(0, -'bin/codex'.length) + 'CodexCLI.app/Contents/MacOS/codex')
    )
      return launcher
  }
  if (id === 'cursor') {
    // The cursor editor's launcher resolves to .../bin/code on macOS.
    const agents = candidates.filter((path) => /[\\/]cursor-agent(?:\.exe)?$/i.test(path))
    return agents.length === 1 ? agents[0] : undefined
  }
  if (id === 'antigravity') {
    const cli = candidates.filter((path) => /[\\/]agy(?:\.exe)?$/i.test(path))
    if (cli.length) return cli.length === 1 ? cli[0] : undefined
  }
  return candidates.length === 1 ? candidates[0] : undefined
}

export const SAFE_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/
export const SAFE_EFFORT_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/

export type LocalOption = { id: string; detected: boolean; direct: boolean }
export function canUseAgent(
  key: string,
  records: LocalOption[] | null,
  ready: boolean,
  hasService = false
) {
  const tool = agentFor(key)
  return (
    ready &&
    !!tool &&
    !!records?.some((row) => row.id === tool.id && row.detected && (row.direct || hasService))
  )
}
