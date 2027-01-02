import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, win32 } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { launchHeld, type BrowserStatus } from '../../shared/types'

const exec = promisify(execFile)
type Installation = NonNullable<BrowserStatus['installation']>

export function browserPaths(os: NodeJS.Platform, home: string, env: NodeJS.ProcessEnv) {
  if (os === 'darwin')
    return ['/Applications', join(home, 'Applications')].flatMap((root) =>
      ['dsphere.app', 'DSphere.app', 'DSphere Browser.app'].map((name) =>
        join(root, name, 'Contents', 'MacOS', 'dsphere')
      )
    )
  if (os !== 'win32') return []
  const local = env.LOCALAPPDATA || win32.join(home, 'AppData', 'Local')
  return [local, win32.join(local, 'Programs'), env.ProgramFiles, env['ProgramFiles(x86)']].flatMap(
    (root) =>
      !root || !win32.isAbsolute(root) || root.startsWith('\\\\')
        ? []
        : ['DSphere', 'DSphere Browser'].flatMap((name) => [
            win32.join(root, name, 'Application', 'dsphere.exe'),
            win32.join(root, name, 'dsphere.exe')
          ])
  )
}

async function registeredPaths(signal: AbortSignal) {
  const options = {
    timeout: 1800,
    windowsHide: true,
    signal,
    maxBuffer: 65536,
    encoding: 'utf8' as const
  }
  if (process.platform === 'darwin') {
    const { stdout } = await exec(
      '/usr/bin/mdfind',
      ['kMDItemCFBundleIdentifier == "org.dsphere.dsphere"'],
      options
    )
    return stdout
      .split('\n')
      .filter(
        (x) =>
          x.startsWith('/') &&
          x.endsWith('.app') &&
          !x.includes('/.Trash/') &&
          !x.startsWith('/Volumes/')
      )
      .map((x) => join(x, 'Contents', 'MacOS', 'dsphere'))
  }
  if (process.platform === 'win32' && process.env.SystemRoot) {
    const reg = win32.join(process.env.SystemRoot, 'System32', 'reg.exe')
    const entries = await Promise.all(
      ['HKCU', 'HKLM'].map(async (hive) => {
        const key = hive + '\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\dsphere.exe'
        const result = await exec(reg, ['query', key, '/ve'], options).catch(() => null)
        return result?.stdout.match(/REG_SZ\s+"?([a-z]:\\[^"\r\n]+\\dsphere\.exe)"?/i)?.[1]
      })
    )
    return entries.filter((s): s is string => !!s)
  }
  return []
}

export async function installedBrowser(signal: AbortSignal): Promise<Installation> {
  let inaccessible = false
  const exists = async (files: string[]) =>
    (
      await Promise.all(
        files.map(async (path) => {
          try {
            return (await stat(path)).isFile()
          } catch (e) {
            if (!['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code || ''))
              inaccessible = true
            return false
          }
        })
      )
    ).some(Boolean)
  const defaults = browserPaths(process.platform, homedir(), process.env)
  if (!defaults.length) return 'unknown'
  if (await exists(defaults)) return 'detected'
  signal.throwIfAborted()
  if (await exists(await registeredPaths(signal).catch(() => []))) return 'detected'
  return inaccessible ? 'unknown' : 'not-detected'
}

export function browserResult(connection: BrowserStatus, local: Installation): BrowserStatus {
  const online = connection.instances.length > 0
  // The connector reports these only after finding an installation or a live runtime.
  if (launchHeld(connection))
    return { status: connection.status, installation: 'detected', instances: [] }
  const installed = online || local === 'detected' || connection.status === 'browser-not-running'
  const installation = installed
    ? 'detected'
    : connection.status === 'browser-not-installed'
      ? 'not-detected'
      : local
  if (!online && installation !== 'not-detected' && connection.status === 'browser-incompatible')
    return { ...connection, installation }
  return {
    status: online
      ? 'online'
      : installation === 'detected'
        ? 'offline'
        : installation === 'not-detected'
          ? 'browser-not-installed'
          : 'unavailable',
    installation,
    instances: connection.instances
  }
}
