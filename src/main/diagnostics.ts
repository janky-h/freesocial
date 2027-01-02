import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { setTraceSink } from './runtime/core/trace'

const maxBytes = 2 * 1024 * 1024
const batchBytes = 64 * 1024

// Use the local profile, never the repository or a workspace export directory.
export function startDiagnostics(
  profile: string,
  packaged: boolean,
  build: string,
  setting = process.env.FREESOCIAL_TRACE
) {
  if (packaged || setting === '0') return () => {}
  const folder = join(profile, 'logs')
  const file = join(folder, 'development.log')
  let buffer = ''
  let timer: NodeJS.Timeout | undefined
  let disabled = false
  function flush() {
    if (timer) clearTimeout(timer)
    timer = undefined
    if (!buffer || disabled) return
    try {
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      const bytes = statSync(file, { throwIfNoEntry: false })?.size ?? 0
      if (bytes + Buffer.byteLength(buffer) > maxBytes)
        renameSync(file, join(folder, 'development.previous.log'))
      appendFileSync(file, buffer, { mode: 0o600 })
    } catch {
      disabled = true
      setTraceSink()
      console.warn('FreeSocial development log is unavailable.')
    } finally {
      buffer = ''
    }
  }
  function write(line: string) {
    if (disabled) return
    buffer += line + '\n'
    if (buffer.length >= batchBytes) flush()
    else timer ??= setTimeout(flush, 200).unref()
  }
  setTraceSink(write)
  write(
    JSON.stringify({
      time: new Date().toISOString(),
      event: 'app.start',
      phase: 'event',
      build,
      platform: process.platform,
      arch: process.arch
    })
  )
  return () => {
    setTraceSink()
    flush()
  }
}
