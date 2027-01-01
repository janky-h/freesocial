import { app, dialog } from 'electron'
import { join } from 'node:path'
import { writeFileSync, mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
const [, , profile, entry, output] = process.argv
app.setPath('userData', profile)
dialog.showMessageBox = async () => ({ response: 0 })
dialog.showErrorBox = () => app.exit(1)
mkdirSync(output, { recursive: true })
app.on('browser-window-created', (_, win) => {
  const wc = win.webContents
  let errors = 0
  wc.on('preload-error', () => errors++)
  wc.on('console-message', (_, details) => {
    if (details.level === 'error') errors++
  })
  wc.once('did-finish-load', async () => {
    await wait(1300)
    for (const [tab, y] of [
      ['published', 295],
      ['trends', 267]
    ]) {
      for (const type of ['mouseDown', 'mouseUp'])
        wc.sendInputEvent({
          type,
          x: 68,
          y: Math.round((1440 * y) / 1150),
          button: 'left',
          clickCount: 1
        })
      await wait(550)
      const image = await wc.capturePage()
      assert(!image.isEmpty())
      writeFileSync(join(output, tab + '.png'), image.resize({ width: 1440 }).toPNG())
    }
    app.exit(errors ? 1 : 0)
  })
})
await import(pathToFileURL(entry).href)
