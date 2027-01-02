import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, existsSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import electron from 'electron'
const dir = mkdtempSync(join(tmpdir(), 'fs-owner-'))
const children = []
function launch(marker, profile = dir) {
  const child = spawn(
    electron,
    ['scripts/instance-entry.mjs', profile, join(dir, marker), resolve('out/main/index.js')],
    { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }
  )
  children.push(child)
  return child
}
async function until(ready, label) {
  for (let i = 0; i < 100; i++) {
    if (ready()) return
    await wait(100)
  }
  assert.fail(label)
}
try {
  const owner = launch('first')
  await until(() => existsSync(join(dir, 'first')), 'first launch')
  owner.send('hide')
  await until(() => existsSync(join(dir, 'first.hidden')), 'hide to tray')
  const second = launch('second')
  await until(
    () => second.exitCode !== null || existsSync(join(dir, 'second')),
    'second launch did not exit'
  )
  assert(!existsSync(join(dir, 'second')), 'second writer opened a window')
  assert.equal(second.exitCode, 0)
  assert.equal(owner.exitCode, null)
  await until(() => existsSync(join(dir, 'first.notified')), 'notify owner')
  await until(() => existsSync(join(dir, 'first.shown')), 'restore hidden window')
  const isolated = join(dir, 'independent')
  mkdirSync(isolated)
  const other = launch('other', isolated)
  await until(() => existsSync(join(dir, 'other')), 'independent profile')
  other.send('quit')
  await until(() => other.exitCode !== null, 'independent shutdown')
  owner.send('quit')
  await until(() => owner.exitCode !== null, 'graceful quit')
  const next = launch('third')
  await until(() => existsSync(join(dir, 'third')), 'relaunch')
  next.send('quit')
  await until(() => next.exitCode !== null, 'second shutdown')
  console.log('PASS single owner, second launch, shutdown and restart')
} finally {
  await Promise.all(
    children.map(async (child) => {
      if (child.exitCode !== null || child.signalCode) return
      if (child.connected) child.send('quit')
      for (let n = 0; n < 35 && child.exitCode === null; n++) await wait(100)
      if (child.exitCode === null) child.kill('SIGKILL')
    })
  )
  rmSync(dir, { recursive: true, force: true })
}
