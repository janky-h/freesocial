import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const mac = process.platform === 'darwin'
const binary = resolve(
  process.argv[2] ??
    (mac
      ? 'release/mac' +
        (process.arch === 'arm64' ? '-arm64' : '') +
        '/FreeSocial.app/Contents/MacOS/FreeSocial'
      : 'release/win-unpacked/FreeSocial.exe')
)
assert(existsSync(binary), 'Build the desktop package first')
const dir = mkdtempSync(join(tmpdir(), 'freesocial-packaged-'))
const dbPath = join(dir, 'workspace.sqlite')
async function launch() {
  const child = spawn(binary, ['--user-data-dir=' + dir], { stdio: 'inherit' })
  const exited = once(child, 'exit')
  try {
    for (let wait = 0; wait < 100; wait++) {
      await delay(150)
      assert(child.exitCode === null && child.signalCode === null, 'Package exited during startup')
      if (!existsSync(dbPath)) continue
      const db = new DatabaseSync(dbPath, { readOnly: true })
      try {
        if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='settings'").get()) continue
        const brand = db
          .prepare("SELECT b.id FROM brands b JOIN settings s ON s.value=b.id WHERE s.name='active'")
          .get()
        if (brand) return brand.id
      } finally {
        db.close()
      }
    }
    throw new Error('No active workspace in the isolated packaged profile')
  } finally {
    child.kill()
    const force = setTimeout(() => child.kill('SIGKILL'), 4000)
    try {
      await exited
    } finally {
      clearTimeout(force)
    }
  }
}
try {
  const first = await launch()
  assert.equal(await launch(), first)
  console.log('PASS packaged desktop startup and persistent workspace', process.platform, process.arch)
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
