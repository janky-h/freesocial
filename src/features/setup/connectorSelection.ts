import { createHash } from 'node:crypto'
import { access, constants, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Issue } from '../../main/runtime/core/storage'
import { traceEvent } from '../../main/runtime/core/trace'
import descriptor from './connector-build.json'

function unavailable(reason: 'unsupported' | 'untrusted' | 'missing'): never {
  traceEvent(`dsphere.${reason}`)
  throw new Issue('browser-incompatible')
}

// Pins are ordered by preference. Never take an expected digest from the installation.
export async function selectConnector(
  paths: string[],
  releases: { version: string; sha256: string }[]
): Promise<string> {
  let found = false
  let best: string | undefined
  let rank = releases.length
  for (const path of paths) {
    try {
      const info = await stat(path)
      found = true
      if (!info.isFile() || info.size > 64000000) continue
      await access(path, constants.X_OK)
      const digest = createHash('sha256')
        .update(await readFile(path))
        .digest('hex')
      const index = releases.findIndex((release) => release.sha256 === digest)
      if (index === 0) return path
      if (index > 0 && index < rank) {
        rank = index
        best = path
      }
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) found = true
    }
  }
  return best ?? unavailable(found ? 'untrusted' : 'missing')
}

export async function resolveCommand(): Promise<string> {
  const build = descriptor.builds.find(
    (x) =>
      x.os === (process.platform === 'win32' ? 'windows' : process.platform) && x.arch === process.arch
  )
  if (!build) return unavailable('unsupported')
  const paths = ['.agents', '.codex', '.claude', join('.gemini', 'config')].map((root) =>
    join(homedir(), root, 'skills', 'dsphere-agent', 'assets', 'native', build.path)
  )
  return selectConnector(paths, build.releases)
}
